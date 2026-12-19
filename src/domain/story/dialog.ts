import type { DialogChoice, DialogConfig, DialogDef } from '../../core/configTypes';
import type { SaveV1 } from '../../data/SaveSchema';
import { evalConditions } from './condEval';
import { applyEffects, type EffectLimits } from './effects';

export interface DialogState {
  dialogId: string;
  lineIndex: number;
}

export function startDialog(config: DialogConfig, dialogId: string): DialogState | null {
  const def = config.dialogs.find((d) => d.id === dialogId);
  if (!def || def.lines.length === 0) return null;
  return { dialogId, lineIndex: 0 };
}

export function dialogDef(config: DialogConfig, state: DialogState): DialogDef | null {
  return config.dialogs.find((d) => d.id === state.dialogId) ?? null;
}

export function currentLineKey(config: DialogConfig, state: DialogState): string | null {
  const def = dialogDef(config, state);
  return def?.lines[state.lineIndex] ?? null;
}

export function isLastLine(config: DialogConfig, state: DialogState): boolean {
  const def = dialogDef(config, state);
  return !!def && state.lineIndex >= def.lines.length - 1;
}

export function advanceLine(config: DialogConfig, state: DialogState): DialogState {
  const def = dialogDef(config, state);
  if (!def) return state;
  return { ...state, lineIndex: Math.min(state.lineIndex + 1, def.lines.length - 1) };
}

/** 选项条件同样走 DSL；不满足的选项不渲染（避免“点了没反应”） */
export function availableChoices(config: DialogConfig, state: DialogState, save: SaveV1): DialogChoice[] {
  const def = dialogDef(config, state);
  if (!def?.choices) return [];
  return def.choices.filter((c) => !c.cond || evalConditions(save, c.cond).ok);
}

export interface ChooseInput {
  config: DialogConfig;
  state: DialogState;
  choiceId: string;
  save: SaveV1;
  limits: EffectLimits;
}

export type ChooseResult =
  | { ok: true; save: SaveV1; applied: string[]; next: DialogState | null }
  | { ok: false; reason: 'notFound' | 'notLastLine' | 'cond' };

export function chooseDialog(input: ChooseInput): ChooseResult {
  const { config, state, choiceId, save, limits } = input;
  const choice = availableChoices(config, state, save).find((c) => c.id === choiceId);
  if (!choice) return { ok: false, reason: 'cond' };
  if (!isLastLine(config, state)) return { ok: false, reason: 'notLastLine' };
  const effects = applyEffects(save, choice.effects, limits);
  const next = choice.next ? startDialog(config, choice.next) : null;
  return { ok: true, save: effects.save, applied: effects.applied, next };
}
