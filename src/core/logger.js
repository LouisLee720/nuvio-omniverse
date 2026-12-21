/**
 * Structured JSON logger with automatic secret redaction.
 * Ensures API keys, tokens, and authorization headers are never written to logs.
 */

const LOG_LEVELS = Object.freeze({
  trace: 10,
  debug: 20,
  info: 30,
  warn: 40,
  error: 50,
  silent: 100,
});

const SENSITIVE_KEY_PATTERN =
  /(api[-_]?key|token|secret|password|passwd|authorization|cookie|credential|private[-_]?key)/i;

const SENSITIVE_STRING_PATTERNS = [
  { regex: /(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, replacement: '$1[REDACTED]' },
  { regex: /([?&](?:api_?key|key|token|access_token|secret)=)[^&\s]+/gi, replacement: '$1[REDACTED]' },
];

export function redactString(value) {
  if (typeof value !== 'string') return value;
  let result = value;
  for (const { regex, replacement } of SENSITIVE_STRING_PATTERNS) {
    result = result.replace(regex, replacement);
  }
  return result;
}

export function sanitizeForLog(value, depth = 0, seen = new WeakSet()) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactString(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;

  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactString(value.message),
      code: value.code,
      statusCode: value.statusCode,
    };
  }

  if (depth >= 6) return '[MAX_DEPTH]';

  if (typeof value === 'object') {
    if (seen.has(value)) return '[CIRCULAR]';
    seen.add(value);

    if (Array.isArray(value)) {
      return value.slice(0, 50).map((item) => sanitizeForLog(item, depth + 1, seen));
    }

    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = v ? '[REDACTED]' : '';
      } else {
        out[k] = sanitizeForLog(v, depth + 1, seen);
      }
    }
    return out;
  }

  return String(value);
}

export class Logger {
  constructor(options = {}) {
    const levelName = String(options.level || process.env.LOG_LEVEL || 'info').toLowerCase();
    this.levelName = Object.prototype.hasOwnProperty.call(LOG_LEVELS, levelName) ? levelName : 'info';
    this.levelValue = LOG_LEVELS[this.levelName];
    this.bindings = options.bindings ? sanitizeForLog(options.bindings) : {};
    this.sink = options.sink || ((line, isError) => {
      if (isError) {
        process.stderr.write(`${line}\n`);
      } else {
        process.stdout.write(`${line}\n`);
      }
    });
  }

  child(extraBindings = {}) {
    return new Logger({
      level: this.levelName,
      bindings: { ...this.bindings, ...sanitizeForLog(extraBindings) },
      sink: this.sink,
    });
  }

  log(level, msg, meta) {
    const weight = LOG_LEVELS[level] ?? LOG_LEVELS.info;
    if (weight < this.levelValue) return;

    const record = {
      ts: new Date().toISOString(),
      level,
      service: 'nuvio-omniverse',
      ...this.bindings,
      msg: redactString(String(msg)),
    };

    if (meta && typeof meta === 'object') {
      const cleanMeta = sanitizeForLog(meta);
      for (const [k, v] of Object.entries(cleanMeta)) {
        if (!(k in record)) {
          record[k] = v;
        } else {
          record[`meta_${k}`] = v;
        }
      }
    }

    this.sink(JSON.stringify(record), weight >= LOG_LEVELS.error);
  }

  trace(msg, meta) { this.log('trace', msg, meta); }
  debug(msg, meta) { this.log('debug', msg, meta); }
  info(msg, meta) { this.log('info', msg, meta); }
  warn(msg, meta) { this.log('warn', msg, meta); }
  error(msg, meta) { this.log('error', msg, meta); }
}

export function createLogger(options = {}) {
  return new Logger(options);
}
