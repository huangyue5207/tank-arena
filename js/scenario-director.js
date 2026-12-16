import { getWalls } from './map.js';
import { parseActionPlan, playActionPlan, SCENARIO_LIMITS } from './scenario.js';

export function directorPrompt() {
  const limits = SCENARIO_LIMITS;
  const walls = getWalls().map((wall) => `${wall.x1},${wall.y1},${wall.x2},${wall.y2}`).join('; ');
  return [
    '你是坦克剧本导演。把用户的自然语言描述转换成一个 JSON 动作计划，不要输出解释。',
    `场地宽 ${limits.worldWidth}、高 ${limits.worldHeight}，可活动区域 y 从 ${limits.arenaTop} 到 ${limits.arenaBottom}。`,
    `坦克编号只能是 ${limits.tankIds.join('、')}。坦克半径 ${limits.tankRadius}。`,
    `最高速度 ${limits.maxSpeed} 像素/秒，转向速率 ${limits.turnRate} 弧度/秒，子弹速度 ${limits.bulletSpeed} 像素/秒，开火冷却 ${limits.fireCooldown} 秒。`,
    `时长必须在 ${limits.minDuration} 到 ${limits.maxDuration} 秒之间。`,
    `墙体线段：${walls}。`,
    'JSON 字段：duration、tanks、cues、bullets、expect。',
    'tanks 每项包含 id、x、y、heading，turret 可选。cues 每项包含 tank、start、end，以及可选的 turn、throttle、fire、aim。',
    'turn 和 throttle 范围是 -1 到 1。同一时间以后写的动作覆盖先写的动作。没有动作的坦克保持静止且不开火。',
    'bullets 可省略；如有，每项包含 ownerId、x、y、vx、vy。',
    'expect 至少包含 alive、dead、moved、kills 之一。kills 每项包含 killerId 和 victimId。',
    '只能安排这些动作，不能修改碰撞、反弹或击杀结果。',
  ].join('\n');
}

export function revisionPrompt(outcome) {
  return [
    '上次演出没有达到预期。',
    ...outcome.failures,
    `实际轨迹：${JSON.stringify(outcome.trace)}`,
    '请只输出修正后的 JSON 动作计划。',
  ].join('\n');
}

export function chatCompletionsUrl(baseUrl) {
  const base = String(baseUrl ?? '').trim().replace(/\/+$/, '');
  if (!base) throw new Error('请先填写模型接口。');
  return base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
}

export async function callChatModel({ baseUrl, apiKey, model, messages, fetchImpl = fetch }) {
  if (!String(apiKey ?? '').trim()) throw new Error('请先填写模型密钥。');
  if (!String(model ?? '').trim()) throw new Error('请先填写模型名。');
  const response = await fetchImpl(chatCompletionsUrl(baseUrl), {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model, messages, temperature: 0.2 }),
  });
  if (!response.ok) throw new Error(`模型接口返回 ${response.status}。`);
  const body = await response.json();
  const content = body.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) throw new Error('模型没有返回动作计划。');
  return content;
}

export async function directScenario(description, complete) {
  const text = String(description ?? '').trim();
  if (!text) return { ok: false, error: '请先写下剧本。', retried: false };
  const messages = [
    { role: 'system', content: directorPrompt() },
    { role: 'user', content: text },
  ];
  const first = await complete(messages);
  let plan;
  try {
    plan = parseActionPlan(first);
  } catch (error) {
    return { ok: false, error: error.message, retried: false };
  }
  let outcome = playActionPlan(plan);
  if (outcome.ok) return { ...outcome, retried: false };
  messages.push(
    { role: 'assistant', content: typeof first === 'string' ? first : JSON.stringify(first) },
    { role: 'user', content: revisionPrompt(outcome) },
  );
  try {
    outcome = playActionPlan(await complete(messages));
  } catch (error) {
    return { ...outcome, ok: false, error: error.message, retried: true };
  }
  return { ...outcome, retried: true, error: outcome.ok ? '' : outcome.failures.join('\n') };
}
