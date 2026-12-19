import type { Pilot, RangePilot } from '@cosmica/engine';
import { Field, Input, NativeSelect } from '@/components/ui/input';

export type PilotSetup = Omit<RangePilot, 'profile' | 'rangeLow' | 'rangeHigh'> & {
  profile: Pilot['profile'] | 'classic';
  rangeLow: string;
  rangeHigh: string;
  turnSpeed: string;
  opportunisticTargeting: boolean;
};

export const DEFAULT_PILOT: PilotSetup = {
  profile: 'classic', rangeLow: '75', rangeHigh: '85', turnSpeed: '45', evasion: 'off', radarWarning: false, opportunisticTargeting: false,
};

export const PILOT_LABELS: Record<PilotSetup['profile'], string> = {
  classic: 'Classic',
  'classic-turn-brake': 'Classic · slow on turns',
  'hold-range': 'Hold range',
  'maneuvering-fire': 'Maneuvering fire',
};

export function toPilot(setup: PilotSetup, player: number): Pilot | undefined {
  if (setup.profile === 'classic') return undefined;
  if (setup.profile === 'classic-turn-brake') {
    const turnSpeed = Number(setup.turnSpeed) / 100;
    if (setup.turnSpeed === '' || !(turnSpeed >= 0 && turnSpeed <= 1)) throw new RangeError(`Player ${player}: choose a turning speed from 0% to 100%.`);
    return { profile: setup.profile, turnSpeed };
  }
  const rangeLow = Number(setup.rangeLow) / 100;
  const rangeHigh = Number(setup.rangeHigh) / 100;
  if (!(rangeLow >= 0.1 && rangeHigh <= 1 && rangeLow <= rangeHigh)) {
    throw new RangeError(`Player ${player}: choose a range band between 10% and 100%, with the lower end first.`);
  }
  return { profile: setup.profile, rangeLow, rangeHigh, evasion: setup.evasion, radarWarning: setup.radarWarning };
}

export function PilotSettings({ player, setup, disabled, onChange }: {
  player: number;
  setup: PilotSetup;
  disabled: boolean;
  onChange: (next: PilotSetup) => void;
}) {
  const prefix = `sim-pilot-${player}`;
  return (
    <fieldset disabled={disabled} className="space-y-2 rounded-md border border-border p-3">
      <legend className="px-1 text-sm font-medium">Player {player}</legend>
      <Field label={`Player ${player} pilot`} htmlFor={prefix}>
        <NativeSelect id={prefix} value={setup.profile} onChange={(event) => onChange({ ...setup, profile: event.target.value as PilotSetup['profile'] })}>
          {Object.entries(PILOT_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </NativeSelect>
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={setup.opportunisticTargeting} onChange={(event) => onChange({ ...setup, opportunisticTargeting: event.target.checked })} />
        Prefer targets in firing arc
      </label>
      <p className="text-xs text-muted-foreground">Prefer enemies a working weapon can already reach, in any direction.</p>
      {setup.profile === 'classic-turn-brake' && (
        <Field label="Turning speed (%)" htmlFor={`${prefix}-turn-speed`} hint="Share of normal speed during a turn. Small aim corrections keep full speed.">
          <Input id={`${prefix}-turn-speed`} type="number" min={0} max={100} step={1} required value={setup.turnSpeed}
            onChange={(event) => onChange({ ...setup, turnSpeed: event.target.value })} />
        </Field>
      )}
      {(setup.profile === 'hold-range' || setup.profile === 'maneuvering-fire') && (
        <>
          <p className="text-xs text-muted-foreground">
            {setup.profile === 'hold-range' ? 'Brake and line up the longest working gun.' : 'Keep moving while lining up the longest working gun.'}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Range from (%)" htmlFor={`${prefix}-low`}>
              <Input id={`${prefix}-low`} type="number" min={10} max={100} step={1} required value={setup.rangeLow}
                onChange={(event) => onChange({ ...setup, rangeLow: event.target.value })} />
            </Field>
            <Field label="Range to (%)" htmlFor={`${prefix}-high`}>
              <Input id={`${prefix}-high`} type="number" min={10} max={100} step={1} required value={setup.rangeHigh}
                onChange={(event) => onChange({ ...setup, rangeHigh: event.target.value })} />
            </Field>
          </div>
          <Field label="Evasion" htmlFor={`${prefix}-evasion`}>
            <NativeSelect id={`${prefix}-evasion`} value={setup.evasion}
              onChange={(event) => onChange({ ...setup, evasion: event.target.value as RangePilot['evasion'] })}>
              <option value="off">Off</option>
              <option value="under-fire">When under fire</option>
              <option value="threatened">When threatened</option>
            </NativeSelect>
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={setup.radarWarning} disabled={setup.evasion === 'off'}
              onChange={(event) => onChange({ ...setup, radarWarning: event.target.checked })} />
            Radar early warning
          </label>
        </>
      )}
    </fieldset>
  );
}
