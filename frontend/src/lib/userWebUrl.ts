export type UserWebUrlInputErrorCode = 'empty' | 'unsupported_format' | 'unsafe_target';

export class UserWebUrlInputError extends Error {
  readonly code: UserWebUrlInputErrorCode;

  constructor(code: UserWebUrlInputErrorCode, message: string) {
    super(message);
    this.name = 'UserWebUrlInputError';
    this.code = code;
  }
}

const IPV4_PATTERN = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const DOMAIN_LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

const isNonPublicIpv4 = (hostname: string): boolean => {
  if (!IPV4_PATTERN.test(hostname)) {
    return false;
  }
  const [a, b] = hostname.split('.').map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 0 || b === 168)) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
};

const isNonPublicIpv6 = (hostname: string): boolean => {
  const address = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!address.includes(':')) {
    return false;
  }

  // Public IPv6 global-unicast addresses are in 2000::/3. The backend still
  // resolves and validates DNS targets; this check blocks literal local,
  // link-local, mapped IPv4 and multicast addresses before submission.
  return !/^[23][0-9a-f]{3}(?::|$)/.test(address) || address.startsWith('2001:db8:');
};

const assertPublicWebHostname = (hostname: string): void => {
  const normalizedHostname = hostname.replace(/\.$/, '').toLowerCase();
  if (
    !normalizedHostname ||
    normalizedHostname === 'localhost' ||
    normalizedHostname.endsWith('.localhost') ||
    isNonPublicIpv4(normalizedHostname) ||
    isNonPublicIpv6(normalizedHostname)
  ) {
    throw new UserWebUrlInputError('unsafe_target', '该网址指向本机、私网或非公开地址。');
  }

  if (IPV4_PATTERN.test(normalizedHostname) || normalizedHostname.includes(':')) {
    return;
  }

  const labels = normalizedHostname.split('.');
  if (labels.length < 2 || labels.some((label) => !DOMAIN_LABEL_PATTERN.test(label))) {
    throw new UserWebUrlInputError('unsupported_format', '网址格式不支持。');
  }
};

const hasExplicitHttpProtocol = (value: string): boolean => /^https?:\/\//i.test(value);

const addDefaultProtocol = (value: string): string => {
  if (value.startsWith('//')) {
    throw new UserWebUrlInputError('unsupported_format', '请使用 http:// 或 https:// 开头的网址。');
  }

  const schemeMatch = value.match(/^([a-z][a-z0-9+.-]*):(.*)$/i);
  if (!schemeMatch) {
    return `https://${value}`;
  }

  const scheme = schemeMatch[1].toLowerCase();
  if (scheme === 'http' || scheme === 'https') {
    throw new UserWebUrlInputError('unsupported_format', '请完整输入 http:// 或 https://。');
  }

  // A naked host with a port (example.com:8080) resembles a URL scheme to a
  // regular expression, but is valid user input and should receive https://.
  if (scheme.includes('.') && /^\d+(?:\/|$)/.test(schemeMatch[2])) {
    return `https://${value}`;
  }

  throw new UserWebUrlInputError('unsupported_format', '仅支持 http:// 和 https:// 网页地址。');
};

export const normalizeUserWebUrlInput = (value: string): string => {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new UserWebUrlInputError('empty', '请先粘贴一个网页链接。');
  }

  const candidate = hasExplicitHttpProtocol(trimmed) ? trimmed : addDefaultProtocol(trimmed);
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    throw new UserWebUrlInputError('unsupported_format', '网址格式不支持，请检查后重试。');
  }

  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) {
    throw new UserWebUrlInputError(
      'unsupported_format',
      url.username || url.password ? '不支持带账号或密码的网址。' : '仅支持 http:// 和 https:// 网页地址。',
    );
  }

  assertPublicWebHostname(url.hostname);
  url.hostname = url.hostname.replace(/\.$/, '').toLowerCase();
  return url.toString();
};

export const getUserWebUrlIdentity = (value: string | null | undefined): string => {
  if (!value?.trim()) {
    return '';
  }

  try {
    const url = new URL(normalizeUserWebUrlInput(value));
    url.hash = '';
    if ((url.protocol === 'http:' && url.port === '80') || (url.protocol === 'https:' && url.port === '443')) {
      url.port = '';
    }
    const pathname = url.pathname === '/' ? '' : url.pathname.replace(/\/+$/, '');
    return `${url.protocol}//${url.host.toLowerCase()}${pathname}${url.search}`;
  } catch {
    return '';
  }
};
