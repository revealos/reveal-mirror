import { describe, expect, it } from 'vitest';
import type { PageFeatures } from './features.ts';
import { guessTask, pageText, type TaskCentroids } from './smart.ts';

const model: TaskCentroids = {
  tasks: ['sales', 'purchases', 'other'],
  dim: 3,
  threshold: 0.1,
  centroids: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
};

describe('guessTask', () => {
  it('picks the nearest task when it clearly leads', () => {
    expect(guessTask([0.1, 0.9, 0.1], model)?.task).toBe('purchases');
    // Length does not matter, only direction.
    expect(guessTask([0.2, 1.8, 0.2], model)?.task).toBe('purchases');
  });

  it('answers nothing when two tasks are close or the vector does not fit', () => {
    expect(guessTask([0.5, 0.52, 0], model)).toBeNull();
    expect(guessTask([1, 0], model)).toBeNull();
  });
});

describe('pageText', () => {
  it('uses only the address words and interface labels', () => {
    const features: PageFeatures = {
      app: 'quickbooks',
      host: 'qbo.intuit.com',
      route: '/app/{id}/bills',
      landmarks: ['h:bills', 'button:pay bills', 'nav:expenses', 'sel:bills', 'link:help'],
      candidates: [],
    };
    expect(pageText(features)).toBe(
      [
        'qbo page app bills',
        'headings: bills',
        'selected: bills',
        'actions: pay bills; help',
        'menu: expenses',
      ].join('\n'),
    );
  });
});
