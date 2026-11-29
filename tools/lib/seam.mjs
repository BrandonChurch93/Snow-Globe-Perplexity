// The seam's step of a loop, cell by cell (order 355, addition S2).
//
// A loop closes when the step from its last frame back to its first is a step like the steps beside it. A frame drawn
// one past the last can be equal to frame 0 and the loop can still jump: equal pixels at that one end say nothing of a
// pattern that does not come round with the frame, nor of a reader of the time that lies inside the loop, is masked in
// that frame or is cancelled by another. The step across the seam, held against the steps beside it, sees a jump.
//
// Over the whole frame a jump in one small place does not show, so the frame is cut into a fixed grid and every cell is
// held on its own. The numbers of SEAM_STEP are from measure and are written beside it.
//
// What this rule is: a check at the draft tier that holds the seam order 355 mended from coming back (the trickle and the
// rings of the pool started again there). It proves neither that every reader of the time closes nor every seam an eye
// can see. MEASURED by the second reader of that mend through seamStep as it stands: on the head's own four frames a
// yellow patch of 6 by 6 pixels split over the border of two cells passes at 1.228 times, where one of 4 by 4 inside a
// cell fails at 1.489; and an ordinary smooth grey ramp that steps 2, 3 and 2 fails at 1.500, where there is no seam.
// Its words on the rest: much motion near in time hides a jump, much motion near in place need not. Both kinds are
// held on made pictures in tests/card-seam.test.ts.

/**
 * The grid, the factor and the floor.
 *
 * `columns` by `rows` cells over the frame, whatever its size (60 by 60 pixels in hd). In each cell, and in the whole
 * frame, the step is the mean absolute difference of the three colour channels in levels of 255. The step across the
 * seam may be at most `times` the larger of the two steps beside it. Where almost nothing moves, the steps beside the
 * seam are the grain of the draft tier's two samples and the crawl of a sharp edge, and their ratio says nothing, so a
 * step beside the seam counts as `floor` at least: a quiet cell fails only when its seam steps by more than `floor`
 * times `times`.
 *
 * MEASURED on the card loop in spring (hd, draft, frames 238, 239, 0 and 1 of the card):
 * - Engine aa688ed3239b3661, where the trickle and the rings of the pool started again at the seam: three cells over
 *   the factor. The pool, x 600 to 660, y 960 to 1020: 1.834 across the seam beside 1.062 and 1.200, 1.528 times. The
 *   trickle, x 720 to 780, y 720 to 780: 6.665 beside 4.428 and 3.258, 1.505 times. The foot of the trickle in the
 *   pool, x 660 to 720, y 960 to 1020: 3.717 beside 2.700 and 2.470, 1.376 times. The whole frame: 1.856 beside 1.853
 *   and 1.849, which is why the cells are held one by one.
 * - Engine b29f371d38e19ac7, where their clock folds at the landing: the largest ratio of any cell is 1.068.
 * - Where there is no seam (the same measure on that engine around the steps 237 to 238, 238 to 239, 0 to 1 and 1 to 2):
 *   the largest ratio of any cell is 1.099 to 1.155.
 * - Cells of 40 pixels do not part the two as well: an edge of a petal lying on the table crawls by a row of pixels in
 *   one frame and gives 1.31 to 1.38 where nothing starts again, against 1.42 to 1.54 in the trickle.
 * - The grain where nothing moves is 0.5 to 0.8 a step (the table), so the floor lies above it.
 */
export const SEAM_STEP = { columns: 32, rows: 18, times: 1.3, floor: 1.2 }

/** The sum of the absolute differences of the colour channels of two pictures inside a box, and the count of them. */
function stepSum(a, b, x0, y0, x1, y1) {
  let sum = 0
  for (let y = y0; y < y1; y++) {
    let o = (y * a.width + x0) * 4
    for (let x = x0; x < x1; x++, o += 4) sum += Math.abs(a.data[o] - b.data[o]) + Math.abs(a.data[o + 1] - b.data[o + 1]) + Math.abs(a.data[o + 2] - b.data[o + 2])
  }
  return { sum, count: (x1 - x0) * (y1 - y0) * 3 }
}

const three = (v) => v.toFixed(3)

/**
 * Holds the step across the seam against the steps beside it.
 *
 * `four` is the last frame but one, the last frame, the first frame and the second, each `{ width, height, data }` with
 * four bytes a pixel (as `pixels()` of pixels.mjs reads a file). Returns `pass`, the three steps and the ratio of the
 * whole frame, the same for the cell with the largest ratio (its box in pixels, `x1` and `y1` not included), the count
 * of cells over the factor, and one line that says it.
 */
export function seamStep(four, rule = SEAM_STEP) {
  if (!Array.isArray(four) || four.length !== 4) throw new Error("the seam's step takes four pictures: the last frame but one, the last, the first and the second")
  const [beforeLast, last, first, second] = four
  const { width, height } = first
  for (const p of four) {
    if (p.width !== width || p.height !== height) throw new Error(`the seam's step takes four pictures of one size: ${four.map((q) => `${q.width} by ${q.height}`).join(', ')}`)
    if (p.data.length < width * height * 4) throw new Error(`the seam's step takes pictures of four bytes a pixel: ${p.data.length} bytes for ${width} by ${height}`)
  }
  const { columns, rows, times, floor } = rule
  const held = (before, seam, after) => ({ before, seam, after, ratio: seam / Math.max(before, after, floor) })
  const edge = (k, count, size) => Math.round((k * size) / count)

  const total = { before: 0, seam: 0, after: 0, count: 0 }
  let worst = null
  let over = 0
  let cells = 0
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      const x0 = edge(col, columns, width)
      const x1 = edge(col + 1, columns, width)
      const y0 = edge(row, rows, height)
      const y1 = edge(row + 1, rows, height)
      if (x1 <= x0 || y1 <= y0) continue
      const b = stepSum(beforeLast, last, x0, y0, x1, y1)
      const s = stepSum(last, first, x0, y0, x1, y1)
      const a = stepSum(first, second, x0, y0, x1, y1)
      total.before += b.sum
      total.seam += s.sum
      total.after += a.sum
      total.count += b.count
      const cell = { x0, y0, x1, y1, ...held(b.sum / b.count, s.sum / s.count, a.sum / a.count) }
      cells++
      if (cell.ratio > times) over++
      if (!worst || cell.ratio > worst.ratio) worst = cell
    }
  }
  if (!worst) throw new Error(`the seam's step found no cell in a picture of ${width} by ${height}`)
  const whole = held(total.before / total.count, total.seam / total.count, total.after / total.count)
  const wholeOver = whole.ratio > times
  const pass = over === 0 && !wholeOver
  const place = `x ${worst.x0} to ${worst.x1}, y ${worst.y0} to ${worst.y1}`
  const rule3 = `${times} times the larger step beside it (a step beside it counts as ${floor} of 255 at least)`
  const line = pass
    ? `the step across the seam is at most ${rule3}: the whole frame steps ${three(whole.seam)} beside ${three(whole.before)} before and ${three(whole.after)} after, and of ${cells} cells the largest ratio is ${three(worst.ratio)}, in the cell ${place} (${three(worst.seam)} beside ${three(worst.before)} and ${three(worst.after)})`
    : `the step across the seam is more than ${rule3} in ${over} of ${cells} cells${wholeOver ? ' and in the whole frame' : ''}: the worst cell is ${place}, ${three(worst.seam)} across the seam beside ${three(worst.before)} before and ${three(worst.after)} after, ${three(worst.ratio)} times; the whole frame steps ${three(whole.seam)} across the seam beside ${three(whole.before)} before and ${three(whole.after)} after`
  return { pass, cells, over, times, floor, whole, worst, line }
}
