// Flexi AI-3B.2 (§7) · makes the throw-away database the UAT backend insists on (src/infra/uat-database-guard.mjs in
// fitflex-functions): local, named fitflex_uat_*, owned by its own account of the same name that has no other right.
// Nothing about the guard is relaxed for the test. Run by playwright.assistant-knowledge.config.ts, from the functions checkout.
//   AK_UAT_ADMIN_URL   the local test server, as an account that may create a database
//   DATABASE_URL       the UAT database, with the account and this run's random password
const path = require('node:path');
const { Client } = require(require.resolve('pg', { paths: [process.cwd()] }));

(async () => {
  const uat = new URL(process.env.DATABASE_URL); const admin = new URL(process.env.AK_UAT_ADMIN_URL);
  const name = path.basename(uat.pathname); const local = ['localhost', '127.0.0.1', '[::1]'];
  if (!/^fitflex_uat_e2e_[a-z0-9_]+$/.test(name) || uat.username !== name) throw new Error('refused: not a fitflex_uat_e2e_* database with its own account');
  if (!local.includes(uat.hostname) || !local.includes(admin.hostname)) throw new Error('refused: the server is not this computer');
  admin.pathname = '/postgres';
  const db = new Client({ connectionString: admin.toString() }); await db.connect();
  const quoted = db.escapeLiteral(decodeURIComponent(uat.password));
  const { rowCount: role } = await db.query('select 1 from pg_roles where rolname = $1', [name]);
  await db.query(`${role ? 'alter' : 'create'} role "${name}" login nosuperuser nocreatedb nocreaterole noreplication nobypassrls password ${quoted}`);
  const { rowCount: made } = await db.query('select 1 from pg_database where datname = $1', [name]);
  if (!made) {
    // A non-superuser administrator may only give a database to a role it belongs to: join it for this one statement.
    const { rows: [me] } = await db.query('select rolsuper, current_user as name from pg_roles where rolname = current_user');
    if (!me.rolsuper) await db.query(`grant "${name}" to current_user`);
    await db.query(`create database "${name}" owner "${name}"`);
    if (!me.rolsuper) await db.query(`revoke "${name}" from current_user`);
  }
  await db.end();
})().catch((e) => { console.error(`[assistant-uat-db] ${e.message}`); process.exit(1); });
