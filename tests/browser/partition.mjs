// Node's --test-shard splits files, not cases. The site suite shares one
// preview server and browser per process, with a fresh context per case.
export function partition(register, spec = '0/1') {
  const [index, count] = spec.split('/').map(Number)
  if (!/^\d+\/\d+$/.test(spec) || !Number.isSafeInteger(count) || index >= count) {
    throw new Error(`Invalid zero-based BROWSER_SHARD: ${spec}`)
  }
  let next = 0
  return (...args) => {
    if (next++ % count === index) return register(...args)
  }
}
