import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { buzz, goBack, inApp } from '../src/ui/native';

/** A page with these overlays, bottom first, and whether its screen has a way back. */
function page(overlays: { back?: boolean; out?: boolean }[], way: boolean) {
  const pressed: string[] = [];
  const button = (name: string) => ({ click: () => pressed.push(name) });
  const over = overlays.map((o, i) => ({
    dataset: o.back ? { back: '' } : {}, click: () => pressed.push(`over${i}`), querySelector: () => (o.out ? button(`out${i}`) : null),
  }));
  const root = { querySelectorAll: () => over, querySelector: () => (way ? button('screen') : null) } as unknown as ParentNode;
  return { pressed, root };
}

describe('the phone\'s Back button', () => {
  test('closes what is on top first', () => {
    const { pressed, root } = page([{ back: true }, { back: true }], true);
    expect(goBack(root)).toBe(true);
    expect(pressed).toEqual(['over1']);
  });
  test('opens the menu over a choice that has to be made', () => {
    const { pressed, root } = page([{}], true);
    expect(goBack(root)).toBe(true);
    expect(pressed).toEqual(['screen']);
  });
  test('takes the way out of a finished game', () => {
    const { pressed, root } = page([{ out: true }], true);
    goBack(root);
    expect(pressed).toEqual(['out0']);
  });
  test('leaves the screen, and on the title screen says there is nowhere to go', () => {
    const { pressed, root } = page([], true);
    expect(goBack(root)).toBe(true);
    expect(pressed).toEqual(['screen']);
    expect(goBack(page([], false).root)).toBe(false);
  });
  test('every screen has a way back', () => {
    const folder = join(__dirname, '..', 'src', 'ui', 'components');
    const screens = readdirSync(folder).filter((f) => /<main/.test(readFileSync(join(folder, f), 'utf8')));
    expect(screens.length).toBeGreaterThan(8);
    const without = screens.filter((f) => !readFileSync(join(folder, f), 'utf8').includes('data-back'));
    // The title screen is where it all leads, a broken screen has only Reload, and the scene only draws.
    expect(without.filter((f) => !['Home.tsx', 'Crash.tsx', 'Scene.tsx'].includes(f))).toEqual([]);
  });
});

test('in a browser there is no shaking', () => {
  expect(inApp()).toBe(false);
  expect(() => buzz('win')).not.toThrow();
});
