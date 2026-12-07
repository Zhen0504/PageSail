export const HOME_GREETING_QUOTES = [
  '把复杂的想法慢慢读清楚。',
  '今天也给一个问题留点耐心。',
  '从一段文字开始，找到新的连接。',
  '先读一点，答案会靠近一点。',
] as const;

export const getHomeGreeting = (now = new Date()): string => {
  const hour = now.getHours();
  if (hour >= 5 && hour < 11) {
    return '早上好';
  }
  if (hour >= 11 && hour < 14) {
    return '中午好';
  }
  if (hour >= 14 && hour < 18) {
    return '下午好';
  }
  if (hour >= 18 && hour < 23) {
    return '晚上好';
  }
  return '夜深了';
};

export const pickHomeGreetingQuote = (random = Math.random): string => {
  const index = Math.min(
    HOME_GREETING_QUOTES.length - 1,
    Math.max(0, Math.floor(random() * HOME_GREETING_QUOTES.length)),
  );
  return HOME_GREETING_QUOTES[index];
};
