import morgan, { StreamOptions } from "morgan";
import type { Request, Response } from "express";

import log from "./logger";

const stream: StreamOptions = {
  write: (message: string) => {
    const cleaned = message.replace(/\n$/, "");
    log.http(cleaned);
  },
};

const skip = (_req: Request, res: Response) => {
  if (process.env.NODE_ENV === "test") return true;
  return res.statusCode < 400;
};

morgan.token("safe-url", (req: Request) => {
  const raw = req.originalUrl || req.url || "/";
  const qIdx = raw.indexOf("?");
  return qIdx >= 0 ? raw.slice(0, qIdx) : raw;
});

const LOG_FORMAT =
  ':remote-addr - :remote-user [:date[clf]] ":method :safe-url HTTP/:http-version" :status :res[content-length] ":referrer" ":user-agent"';

export const httpLogger = morgan(LOG_FORMAT, { stream, skip });
