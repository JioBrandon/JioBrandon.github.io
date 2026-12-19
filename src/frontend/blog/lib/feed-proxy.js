'use strict';

// Node 20 fetch doesn't inherit macOS Network settings. Only honor an
// enabled loopback HTTPS proxy in development. Never change global fetch.
function localProxy() {
  if (process.platform !== 'darwin' || ['production', 'test'].includes(process.env.NODE_ENV)) return;
  try {
    const settings = require('node:child_process').execFileSync('/usr/sbin/scutil', ['--proxy'], {
      encoding: 'utf8',
      timeout: 1000,
    });
    const port = settings.match(/HTTPSPort\s*:\s*(\d+)/)?.[1];
    if (
      port &&
      /HTTPSEnable\s*:\s*1\s/.test(settings) &&
      /HTTPSProxy\s*:\s*127\.0\.0\.1\s/.test(settings)
    )
      return 'http://127.0.0.1:' + port;
  } catch {
    // Network settings may be unavailable in a sandbox.
  }
}

const local = localProxy();
module.exports = function feedProxy(configured = local) {
  if (!configured) return undefined;
  const { ProxyAgent } = require('undici');
  return new ProxyAgent(configured);
};
