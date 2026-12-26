import jwt from 'jsonwebtoken';

export interface RequestOptions {
  method?: string;
  authorization?: string | null;
  query?: Record<string, any>;
  body?: any;
  headers?: Record<string, any>;
}

export function signJwt(
  user: { id: string; username: string },
  secret: string = process.env.JWT_SECRET as string
): string {
  return jwt.sign({ userId: user.id, username: user.username }, secret, { expiresIn: '1h' });
}

export function createRequest(options: RequestOptions = {}): any {
  const headers: Record<string, any> = { ...(options.headers || {}) };
  if (options.authorization !== undefined && options.authorization !== null) {
    headers.authorization = options.authorization;
  }
  return {
    method: (options.method || 'GET').toUpperCase(),
    headers,
    query: options.query || {},
    body: options.body
  };
}

export function createResponse(): any {
  const res: any = {
    statusCode: 200,
    headers: {},
    body: undefined,
    ended: false,
    headersSent: false
  };
  res.status = jest.fn((code: number) => {
    res.statusCode = code;
    return res;
  });
  res.json = jest.fn((payload: any) => {
    res.body = payload;
    res.headersSent = true;
    return res;
  });
  res.setHeader = jest.fn((name: string, value: any) => {
    res.headers[String(name).toLowerCase()] = value;
    return res;
  });
  res.getHeader = jest.fn((name: string) => res.headers[String(name).toLowerCase()]);
  res.end = jest.fn(() => {
    res.ended = true;
    res.headersSent = true;
    return res;
  });
  return res;
}
