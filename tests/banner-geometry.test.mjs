// node --experimental-strip-types --test tests/banner-geometry.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { alignment, clippedRegions, cropRect, normalizeSearch } from '../src/lib/banner-geometry.ts'

const size = (key) => {
  const [width, height] = key.split('x').map(Number)
  return { width, height }
}

test('horizontal trimming ignores vertical alignment', () => {
  const source = size('1920x1080')
  for (const [focus, offset] of Object.entries({ top: 96, bottom: 96, center: 96, left: 0, right: 192 })) {
    const r = cropRect(source, size('640x400'), alignment(focus))
    assert.equal(r.sx, offset)
    assert.equal(r.sy, 0)
    assert.equal(r.sw, 1728)
  }
})

test('vertical trimming ignores horizontal alignment', () => {
  const source = size('1080x1920')
  for (const [focus, offset] of Object.entries({ left: 96, right: 96, center: 96, top: 0, bottom: 192 })) {
    const r = cropRect(source, size('400x640'), alignment(focus))
    assert.equal(r.sy, offset)
    assert.equal(r.sx, 0)
  }
})

test('subject clipping changes as the crop moves', () => {
  const source = size('1920x1080')
  const logo = { label: 'Logo', left: 0, top: 100, right: 150, bottom: 200 }
  const check = (focus) => clippedRegions(source, cropRect(source, size('640x400'), alignment(focus)), [logo])
  assert.deepEqual(check('left'), [])
  assert.deepEqual(check('center'), [logo])
  assert.deepEqual(check('right'), [logo])
})

test('common size separators are interchangeable', () => {
  for (const value of ['640 × 360', '640X360', '640＊360', '640*360']) {
    assert.equal(normalizeSearch(value), '640x360')
  }
})

test('all standard targets are unique and admit a valid crop at both extremes', () => {
  const groups = JSON.parse(readFileSync(new URL('../src/data/banner-master-groups.json', import.meta.url)))
  const targets = new Set()
  for (const group of groups) {
    const source = size(group.master)
    for (const key of group.sizes) {
      assert.equal(targets.has(key), false, key)
      targets.add(key)
      const target = size(key)
      for (const n of [0, 0.5, 1]) {
        const r = cropRect(source, target, { x: n, y: n })
        assert.ok(r.sx >= 0 && r.sy >= 0 && r.sx + r.sw <= source.width && r.sy + r.sh <= source.height)
        assert.ok(Math.abs(r.sw / r.sh - target.width / target.height) < 1e-8)
      }
    }
  }
  assert.equal(targets.size, 240)
})
