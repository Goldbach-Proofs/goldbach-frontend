// What everything that is drawn frame by frame has in common.
const { abs, exp, floor, max } = Math

// Draw at every refresh of the display. From 240 Hz up take an even fraction of
// it, which still makes 120 pictures a second or more, all equally far apart.
export function pacer(target = 120) {
  let last = 0,
    period = 0,
    waited = 0
  return (now) => {
    const gap = now - last
    last = now
    // One late frame says nothing about the display, so follow it only slowly.
    if (gap > 1 && gap < 100) period = period && gap > period ? period + (gap - period) * 0.02 : gap
    const stride = period ? max(1, floor(1000 / period / target + 0.04)) : 1
    if (++waited < stride) return false
    waited = 0
    return true
  }
}

// A computer that cannot draw a large picture at every refresh gets coarser
// pictures instead of fewer. Returns the share of the full resolution to use.
// A coarser picture stays only if it proves faster, so a display or a power
// saving mode that shows 30 pictures a second keeps the full detail.
export function sharpness(steps = [1, 0.66, 0.45]) {
  let last = 0,
    spent = 0,
    count = 0,
    slow = 0,
    before = 0,
    step = 0,
    settled = false
  return (now) => {
    const gap = now - last
    last = now
    if (settled || gap > 500) return steps[step]
    spent += gap
    count++
    if (spent < 1000) return steps[step]
    const mean = spent / count
    spent = count = 0
    if (before && mean > before * 0.85) {
      step--
      settled = true
      return steps[step]
    }
    before = 0
    // Under 45 pictures a second for three seconds: loading the page or another
    // busy moment does not count.
    slow = mean > 22 ? slow + 1 : 0
    if (slow > 2 && step < steps.length - 1) {
      before = mean
      step++
    }
    return steps[step]
  }
}

// Cover the same share of the distance in the same time at any frame rate, and
// land exactly once the rest is too small to see.
export function approach(value, goal, seconds, rate, near) {
  const gap = goal - value
  return abs(gap) <= near ? goal : value + gap * (1 - exp(-seconds * rate))
}

// A critically damped pull towards a goal: quick, without overshoot, and safe
// at any frame rate because it is solved exactly for each time step.
export function pull(position, velocity, goal, seconds, stiffness = 5.4) {
  const distance = position - goal
  const drift = (velocity + stiffness * distance) * seconds
  const fade = exp(-stiffness * seconds)
  return [goal + (distance + drift) * fade, (velocity - stiffness * drift) * fade]
}
