// Schema validation. Used by the command line and the tests, and available to the browser.
import { Ajv2020 } from 'ajv/dist/2020.js';
import type { ErrorObject, ValidateFunction } from 'ajv/dist/2020.js';
import { battleRequestSchema, battleResultSchema, engineResponseSchema, recordingSchema, rulesSchema } from './generated/schemas.js';
import type { BattleRequest, BattleResult, EngineResponse, Recording, Rules } from './generated/types.js';

const ajv = new Ajv2020({ allErrors: true, strict: false });

function describe(errors: ErrorObject[] | null | undefined): string[] {
  return (errors ?? []).map((e) => `${e.instancePath || '/'} ${e.message ?? 'is invalid'}`);
}

function make<T>(schema: object): (value: unknown) => { ok: true; value: T } | { ok: false; errors: string[] } {
  const validate: ValidateFunction = ajv.compile(schema);
  return (value) => (validate(value) ? { ok: true, value: value as T } : { ok: false, errors: describe(validate.errors) });
}

export const validateRequest = make<BattleRequest>(battleRequestSchema);
export const validateResult = make<BattleResult>(battleResultSchema);
export const validateRules = make<Rules>(rulesSchema);
export const validateResponse = make<EngineResponse>(engineResponseSchema);
export const validateRecording = make<Recording>(recordingSchema);
