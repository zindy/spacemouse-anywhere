/**
 * @type {Record<string, string>}
 */
export const define = {};

for (const k in process.env) {
  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k)) {
    define[`process.env.${k}`] = JSON.stringify(process.env[k]);
  }
}
