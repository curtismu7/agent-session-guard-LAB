// A fixture produced by the Real engine against loopback stubs, never settings files or a tenant.
// Vite loads only this plain-data export; test/real.test.js exercises the same route over HTTP.
import { realStub, withRealEnv } from './real-stub.js';
import { realConfig, runRealComparison } from '../server/src/real.js';

const stub = await realStub();
let run;
try {
  await withRealEnv(stub.env, async () => {
    const result = await runRealComparison(realConfig());
    assertNoSecrets(result);
    run = JSON.parse(JSON.stringify(result));
  });
} finally { await stub.close(); }

function assertNoSecrets(value) {
  const text = JSON.stringify(value);
  if (text.includes('stub-only-access-token') || text.includes('test-only-secret-not-for-a-tenant')) throw new Error('Real fixture leaked a stub credential');
}
export default run;

export async function refusedUiRun() {
  const refused = await realStub({ refuseSecondB: true });
  try {
    return await withRealEnv(refused.env, async () => {
      const result = await runRealComparison(realConfig());
      assertNoSecrets(result);
      return JSON.parse(JSON.stringify(result));
    });
  } finally { await refused.close(); }
}
