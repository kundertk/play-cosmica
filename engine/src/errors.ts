export type EngineErrorCode = 'badRequest' | 'unsupportedProtocol' | 'unknownRules' | 'engineError';

/** An error the command line reports to the server as `{ok: false, error: {code, message}}`. */
export class EngineError extends Error {
  readonly code: EngineErrorCode;
  constructor(code: EngineErrorCode, message: string) {
    super(message);
    this.name = 'EngineError';
    this.code = code;
  }
}
