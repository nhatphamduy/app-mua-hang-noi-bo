import { FREQUENT_MONTHS, FREQUENT_REQUESTS, countRequests, monthsBefore } from '../public/history.js';
import { projectKey } from '../public/status.js';

/**
 * Món nào hay mua, món nào đã mua trong dự án này: để xếp lên trước khi hỏi qua Zalo. Chỉ tính trên máy, không gửi sang AI.
 * history: các dòng của mọi phiếu; today: YYYY-MM-DD.
 */
export function usageOf({ history, project = '', today }) {
  const since = monthsBefore(today, FREQUENT_MONTHS);
  const own = project ? history.filter((r) => projectKey(r.project) === projectKey(project)) : [];
  const memo = new Map();
  const about = (v) => {
    if (!memo.has(v.id)) {
      const count = countRequests(v, history, since);
      memo.set(v.id, { count, here: countRequests(v, own, '') > 0, often: v.pin ? v.pin > 0 : count >= FREQUENT_REQUESTS });
    }
    return memo.get(v.id);
  };
  return {
    rank: (v) => { const { count, here, often } = about(v); return (here ? 1000 : 0) + (often ? 500 : 0) + Math.min(count, 400); },
    tag: (v) => { const { here, often } = about(v); return here ? 'đã mua trong dự án này' : often ? 'hay mua' : ''; },
  };
}
