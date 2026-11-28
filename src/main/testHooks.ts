// The test settings that are read before anything else of the app runs. Like every MINIDJ_* test
// setting, they count only in a test run (MINIDJ_TEST=1, which the test launcher sets): an installed
// MiniDJ never takes its data folder or its helper from whatever happens to be in its environment.

const testRun = (env: NodeJS.ProcessEnv): boolean => env.MINIDJ_TEST === '1';

/** The data folder a test run asks for (MINIDJ_USER_DATA); null outside a test run, or when none is asked for. */
export function testUserData(env: NodeJS.ProcessEnv): string | null {
  return testRun(env) && env.MINIDJ_USER_DATA ? env.MINIDJ_USER_DATA : null;
}

/** The environment to look the helper up in: a stand-in helper (MINIDJ_HELPER) counts only in a test run. */
export function helperLookupEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (testRun(env) || env.MINIDJ_HELPER === undefined) return env;
  const { MINIDJ_HELPER: _ignored, ...rest } = env;
  return rest;
}
