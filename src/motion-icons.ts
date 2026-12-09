import type { MotionAction } from './motion-actions.js';

/**
 * The play HUD's icons of what the body is doing (no words, the current
 * one lights up). Drawn with GPT Image through the Codex CLI; their sources and prompts are in
 * assets/motion-icons/. icon-r02 (same day): bold abstract cave-painting symbols that fill the
 * tile (a fist, an open hand, person pictograms), as icon-r01's small figures were hard to read.
 * icon-r03 (same day): the jump redrawn as a star jump with straight legs (the tucked knees of
 * icon-r02 looked like sitting); the other five are icon-r02's. icon-r04: つかむ
 * added, a hand closing onto a stone; the other six are icon-r03's.
 */
export const MOTION_ICON_REVISION = 'icon-r04';
/** The ways of moving first (the top row), then the actions. */
export const MOTION_MOVES = Object.freeze([
  { move: 'stand', label: '止まる' },
  { move: 'walk', label: '歩く' },
  { move: 'run', label: '走る' },
  { move: 'attack', label: '攻撃' },
  { move: 'jump', label: 'ジャンプ' },
  { move: 'pet', label: 'なでる' },
  { move: 'grab', label: 'つかむ' },
] as const);
export type MotionMove = (typeof MOTION_MOVES)[number]['move'];
/** The recognised action each action icon stands for; the others are ways of moving. */
export const MOVE_ACTIONS: Partial<Record<MotionMove, MotionAction>> = {
  attack: 'attack',
  jump: 'jump',
  pet: 'interact',
  grab: 'grab',
};
export const motionIconUrl = (move: MotionMove) =>
  `/motion/icons/${MOTION_ICON_REVISION}/${move}.webp`;
