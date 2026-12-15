/* eslint-disable no-console */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogEntry {
  level: LogLevel;
  message: string;
  context?: string;
  args: unknown[];
  timestamp: string;
}

export type LogSink = (entry: LogEntry) => void;

let customLogSink: LogSink | null = null;

export function setLogSink(sink: LogSink | null): void {
  customLogSink = sink;
}

export function formatLogEntry(entry: LogEntry): string {
  const prefix = entry.context ? `[${entry.context}] ` : '';
  return `${entry.timestamp} ${entry.level.toUpperCase()} ${prefix}${entry.message}`;
}

function isProductionRuntime(): boolean {
  try {
    const viteMeta = import.meta as unknown as { env?: { PROD?: boolean } };
    if (viteMeta?.env?.PROD) return true;
  } catch {
    // Ignore import.meta access errors under non-Vite test runners
  }
  return typeof process !== 'undefined' && process.env?.NODE_ENV === 'production';
}

function emit(level: LogLevel, message: string, args: unknown[], context?: string): void {
  const entry: LogEntry = {
    level,
    message,
    context,
    args,
    timestamp: new Date().toISOString(),
  };

  if (customLogSink) {
    customLogSink(entry);
    return;
  }

  if (level === 'debug' && isProductionRuntime()) {
    return;
  }

  const formatted = context ? `[${context}] ${message}` : message;
  switch (level) {
    case 'debug':
      console.debug(formatted, ...args);
      break;
    case 'info':
      console.info(formatted, ...args);
      break;
    case 'warn':
      console.warn(formatted, ...args);
      break;
    case 'error':
      console.error(formatted, ...args);
      break;
  }
}

export const logger = {
  debug(message: string, ...args: unknown[]): void {
    emit('debug', message, args);
  },
  info(message: string, ...args: unknown[]): void {
    emit('info', message, args);
  },
  warn(message: string, ...args: unknown[]): void {
    emit('warn', message, args);
  },
  error(message: string, ...args: unknown[]): void {
    emit('error', message, args);
  },
  withContext(context: string) {
    return {
      debug: (message: string, ...args: unknown[]) => emit('debug', message, args, context),
      info: (message: string, ...args: unknown[]) => emit('info', message, args, context),
      warn: (message: string, ...args: unknown[]) => emit('warn', message, args, context),
      error: (message: string, ...args: unknown[]) => emit('error', message, args, context),
    };
  },
};
