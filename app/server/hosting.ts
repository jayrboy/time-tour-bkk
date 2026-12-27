// The local Vercel emulator still serves HTTP and runs the local worker.
export function isVercel(env = process.env) {
  return (
    env.VERCEL_ENV !== "development" && (env.VERCEL === "1" || !!env.VERCEL_ENV)
  );
}

export function secureRequest(protocol: string, env = process.env) {
  return protocol === "https:" || isVercel(env);
}
