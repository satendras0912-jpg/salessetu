import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { provisionCustomerDemo } from './provision.mjs';
import { stagingApplicationPermissionsSQL, sqlLiteral } from './contract.mjs';

export const STAGE_ROOT = '/opt/salessetu-customer-demo';
export const PROJECT = 'salessetu-customer-demo-private';
export const NETWORK = 'salessetu-customer-demo-loopback';
export const CLI_VERSION = '3.2.0';
const CONTAINER = `supabase_db_${PROJECT}`;
const sourceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const excluded = 'realtime,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor';

/** Historical replay uses a SQL-only placeholder, not a real login. GoTrue
 * requires finite timestamps and empty token strings rather than SQL NULLs. */
export function disabledBootstrapAuthSQL(expectedDatabaseName) {
  return `do $fixture$ declare field record;
    fixture_id constant uuid := '5eec53aa-d4c3-4baf-b31e-dd4c072dde0b';
  begin
    if current_database() <> ${sqlLiteral(expectedDatabaseName)} then raise exception 'Staging database identity mismatch'; end if;
    if not exists(select 1 from auth.users where id=fixture_id and encrypted_password='') then
      raise exception 'Refusing to change a non-synthetic bootstrap credential';
    end if;
    update auth.users set banned_until='2100-01-01T00:00:00Z' where id=fixture_id;
    for field in select column_name from information_schema.columns
      where table_schema='auth' and table_name='users'
        and data_type in ('text','character varying') and column_name <> 'phone'
    loop
      execute format('update auth.users set %1$I=coalesce(%1$I,%2$L) where id=$1',field.column_name,'') using fixture_id;
    end loop;
  end $fixture$;`;
}

// No hosted access token, production application configuration, provider key,
// database URL, or shell startup file is inherited by the operator commands.
export function operatorEnvironment(env = process.env) {
  return Object.fromEntries(['PATH','HOME','TMPDIR','LANG','SSL_CERT_FILE','NODE_EXTRA_CA_CERTS'].filter(key => env[key]).map(key => [key, env[key]]));
}

export function assertPrivateNetwork(network) {
  if (network.Name !== NETWORK || network.Driver !== 'bridge' || network.Internal !== false ||
      network.Options?.['com.docker.network.bridge.host_binding_ipv4'] !== '127.0.0.1' ||
      ![undefined,'nat'].includes(network.Options?.['com.docker.network.bridge.gateway_mode_ipv4']) ||
      network.Options?.['com.docker.network.bridge.trusted_host_interfaces'] ||
      network.Labels?.['com.salessetu.purpose'] !== PROJECT ||
      Object.values(network.Containers || {}).some(item => !item.Name.endsWith(`_${PROJECT}`))) {
    throw new Error('Refusing an unverified private Docker network.');
  }
}

export function assertPrivateContainers(containers) {
  if (!containers.length) throw new Error('No customer-demo containers are running.');
  for (const container of containers) {
    if (!container.Name?.endsWith(`_${PROJECT}`) || container.HostConfig?.NetworkMode !== NETWORK ||
        Object.values(container.NetworkSettings?.Ports || {}).flatMap(value => value || [])
          .some(binding => binding.HostIp !== '127.0.0.1')) {
      throw new Error('A customer-demo container has an unexpected network or port binding.');
    }
  }
}

export function migrationManifest(names) {
  const ordered = names.filter(name => /^\d+_.+\.sql$/.test(name)).sort();
  if (!ordered.includes('001_initial_schema.sql') || !ordered.includes('036_Platform_Integration_Validation_Engine.sql')) {
    throw new Error('Missing base migration boundaries.');
  }
  return ordered.map(name => ({source: name, staged: name === '20261102093000_lead_capture_duplicate_protection.sql'
    ? '20261102100050_lead_capture_duplicate_protection.sql' : name}));
}

async function command(binary, args, {input, env = {}, cwd = sourceRoot} = {}) {
  return new Promise((accept, reject) => {
    const child = spawn(binary, args, {cwd, env: {...operatorEnvironment(), ...env}, stdio: ['pipe','pipe','pipe']});
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.once('error', () => reject(new Error(`Required operator command unavailable: ${binary}`)));
    child.once('close', async code => {
      if (code === 0) return accept(stdout.trim());
      // CLI startup/status output can contain development keys. Keep it only
      // in the private operator directory, never chat, CI logs, or GitHub.
      await fs.writeFile(join(STAGE_ROOT, 'operator-error.log'), `${stdout}\n${stderr}`, {mode: 0o600});
      reject(new Error(`${binary} failed (${code}); details are in the private operator log.`));
    });
    child.stdin.end(input);
  });
}

async function privateFile(path, content) {
  await fs.writeFile(path, content, {flag: 'wx', mode: 0o600});
}

export async function preparePrivateStage() {
  if (process.platform !== 'linux' || process.getuid?.() !== 0 || sourceRoot !== `${STAGE_ROOT}/source`) {
    throw new Error(`Run only from the dedicated root-owned checkout at ${STAGE_ROOT}/source on the staging VPS.`);
  }
  if (process.env.SALESSETU_PREPARE_PRIVATE_DEMO !== '1') throw new Error('Explicit private demo preparation flag is required.');
  await fs.mkdir(STAGE_ROOT, {recursive:true, mode:0o700});
  const rootStat = await fs.lstat(STAGE_ROOT);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink() || rootStat.uid !== 0 || (rootStat.mode & 0o077)) {
    throw new Error('The dedicated staging directory must be root-owned with mode 700.');
  }
  const availableKB = Number((await fs.readFile('/proc/meminfo','utf8')).match(/^MemAvailable:\s+(\d+)/m)?.[1]);
  const disk = await fs.statfs(STAGE_ROOT);
  if (!(availableKB >= 3 * 1024 * 1024) || Number(disk.bavail) * Number(disk.bsize) < 12 * 1024 ** 3) {
    throw new Error('Insufficient headroom for a private test stack on this shared VPS.');
  }
  const runtime = join(STAGE_ROOT, 'runtime');
  const supabase = join(runtime, 'supabase');
  const migrations = join(supabase, 'migrations');
  const config = await fs.readFile(join(sourceRoot, 'local-staging/customer-demo/config.toml'));
  const sourceMigrations = join(sourceRoot, 'supabase/migrations');
  const manifest = migrationManifest(await fs.readdir(sourceMigrations));
  for (const item of manifest) item.sha256 = createHash('sha256').update(await fs.readFile(join(sourceMigrations,item.source))).digest('hex');
  const identity = JSON.stringify({project: PROJECT, config: createHash('sha256').update(config).digest('hex'), migrations: manifest}, null, 2);
  await fs.mkdir(migrations, {recursive:true, mode:0o700});
  const identityFile = join(STAGE_ROOT,'runtime-identity.json');
  try {
    if (await fs.readFile(identityFile,'utf8') !== identity) throw new Error('This runtime belongs to a different source/configuration. Do not reset it.');
    if (!config.equals(await fs.readFile(join(supabase,'config.toml')))) throw new Error('Private runtime config changed.');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const existing = await fs.readdir(supabase);
    if (existing.some(name => name !== 'migrations') || (await fs.readdir(migrations)).length) throw new Error('Refusing an unmarked existing runtime.');
    await privateFile(identityFile, identity);
    await privateFile(join(supabase,'config.toml'), config);
  }
  try { await fs.access(join(supabase,'.temp/project-ref')); throw new Error('Linked hosted projects are not allowed.'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }

  const knownNetworks = (await command('docker',['network','ls','--format','{{.Name}}'])).split('\n');
  const dockerVersion = await command('docker',['version','--format','{{.Server.Version}}']);
  if (Number(dockerVersion.split('.')[0]) < 28) throw new Error('Docker 28+ is required for safe loopback port publishing; existing Docker was not upgraded.');
  // Docker internal networks cannot provide the CLI's host-port health checks
  // on this host. Use Supabase's documented localhost-bound bridge approach.
  if (!knownNetworks.includes(NETWORK)) await command('docker',['network','create','--driver','bridge','--label',`com.salessetu.purpose=${PROJECT}`,'--opt','com.docker.network.bridge.host_binding_ipv4=127.0.0.1',NETWORK]);
  const network = JSON.parse(await command('docker',['network','inspect',NETWORK]))[0];
  assertPrivateNetwork(network);
  const previousNames = (await command('docker',['ps','-a','--format','{{.Names}}'])).split('\n').filter(name=>name.endsWith(`_${PROJECT}`));
  if (previousNames.length) assertPrivateContainers(JSON.parse(await command('docker',['inspect',...previousNames])));
  const cli = args => command('npx',['--yes',`supabase@${CLI_VERSION}`,...args,'--workdir',runtime,'--network-id',NETWORK]);
  const sql = text => command('docker',['exec','-i',CONTAINER,'psql','-X','--no-psqlrc','-U','postgres','-d','postgres','--set','ON_ERROR_STOP=1','--tuples-only','--no-align'],{input:text});
  const checkBindings = async () => {
    const names = (await command('docker',['ps','-a','--format','{{.Names}}'])).split('\n').filter(name=>name.endsWith(`_${PROJECT}`));
    assertPrivateContainers(JSON.parse(await command('docker',['inspect',...names])));
  };
  for (const item of manifest.filter(item=>Number(item.source.split('_')[0]) <= 36)) {
    await fs.copyFile(join(sourceMigrations,item.source), join(migrations,item.staged));
  }
  console.log('Starting private-only Auth, database and Data API; no public ports or dispatch workers.');
  await cli(['start','--exclude',excluded]);
  try { await checkBindings(); } catch (error) { await cli(['stop']); throw error; }
  // Reuse the established replay fixture, with its known password removed and
  // sign-in disabled. These IDs satisfy historical migrations only.
  const replay = await fs.readFile(join(sourceRoot,'local-staging/scripts/replay-all-migrations-ci.sh'),'utf8');
  const bootstrap = replay.match(/<<'SQL'\n([\s\S]*?)\nSQL/)?.[1];
  if (!bootstrap) throw new Error('Historical staging bootstrap fixture was not found.');
  await sql(bootstrap.replace(/'\$2a\$10\$[^']+'/g,"''"));
  await sql(disabledBootstrapAuthSQL('postgres'));
  for (const item of manifest) await fs.copyFile(join(sourceMigrations,item.source), join(migrations,item.staged));
  await cli(['migration','up']);
  if (Number(await sql('select count(*) from supabase_migrations.schema_migrations;')) !== manifest.length) throw new Error('Full migration replay count did not match.');
  // Supabase's postgres role cannot update cron.job directly. Use pg_cron's
  // owner-aware API rather than broadening table grants or using a superuser.
  await sql("select cron.alter_job(jobid,active:=false) from cron.job where active; update public.ai_call_dispatch_scheduler_settings set enabled=false,endpoint_url='https://disabled.demo.salessetu.invalid';");
  await sql(stagingApplicationPermissionsSQL('postgres'));
  // Remove historical display/email labels from the synthetic bootstrap fixture.
  await sql("update auth.users set email='bootstrap@demo.salessetu.invalid' where id='5eec53aa-d4c3-4baf-b31e-dd4c072dde0b'; update public.profiles set first_name='Demo',last_name='Bootstrap',display_name='Demo Bootstrap' where id='5eec53aa-d4c3-4baf-b31e-dd4c072dde0b'; update public.organizations set email='bootstrap@demo.salessetu.invalid',metadata=metadata-'platform_owner_email' where id='955b8449-5c16-4eeb-a778-e2cd95f44ca7';");
  const status = JSON.parse(await cli(['status','--output','json']));
  const api = status.API_URL, db = new URL(status.DB_URL);
  if (api !== 'http://127.0.0.1:55321' || db.hostname !== '127.0.0.1' || db.port !== '55322' || db.pathname !== '/postgres') throw new Error('Unexpected private API/database target.');
  let password;
  const credentials = join(STAGE_ROOT,'demo-credentials.json');
  try { password = JSON.parse(await fs.readFile(credentials,'utf8')).password; }
  catch (error) { if (error.code !== 'ENOENT') throw error; password=randomBytes(30).toString('base64url'); await privateFile(credentials,JSON.stringify({email:'customer-demo@demo.salessetu.invalid',password})); }
  const result = await provisionCustomerDemo({environment:'staging',supabaseUrl:api,expectedSupabaseOrigin:api,databaseUrl:db.href,expectedDatabaseName:'postgres',serviceKey:status.SERVICE_ROLE_KEY,publishableKey:status.PUBLISHABLE_KEY||status.ANON_KEY,password},{runSql:(_database,text)=>sql(text)});
  await checkBindings();
  await fs.writeFile(join(STAGE_ROOT,'app.env'),[
    'SALESSETU_CUSTOMER_DEMO_MODE=1',
    `SALESSETU_DEMO_EXPECTED_SUPABASE_URL=${api}`,
    `NEXT_PUBLIC_SUPABASE_URL=${api}`,
    `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${status.PUBLISHABLE_KEY||status.ANON_KEY}`,
    'NEXT_PUBLIC_APP_URL=http://127.0.0.1:55300',
    'NEXT_TELEMETRY_DISABLED=1','',
  ].join('\n'),{mode:0o600});
  await fs.writeFile(join(STAGE_ROOT,'verified.json'),JSON.stringify({...result,migrations:manifest.length,access:'server-loopback-only',verifiedAt:new Date().toISOString()},null,2),{mode:0o600});
  console.log(JSON.stringify({...result,migrations:manifest.length,access:'server-loopback-only'}));
}

export async function startPrivateApp() {
  const environment = Object.fromEntries((await fs.readFile(join(STAGE_ROOT,'app.env'),'utf8')).split('\n').filter(Boolean).map(line=>{
    const split=line.indexOf('='); return [line.slice(0,split),line.slice(split+1)];
  }));
  const allowed = new Set(['SALESSETU_CUSTOMER_DEMO_MODE','SALESSETU_DEMO_EXPECTED_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY','NEXT_PUBLIC_APP_URL','NEXT_TELEMETRY_DISABLED']);
  if (Object.keys(environment).some(key=>!allowed.has(key)) || environment.NEXT_PUBLIC_APP_URL !== 'http://127.0.0.1:55300') throw new Error('Unexpected private app environment.');
  const loadState = await command('systemctl',['show','salessetu-customer-demo.service','--property=LoadState','--value']);
  if (loadState !== 'not-found') throw new Error('A customer-demo app unit already exists; it was not restarted.');
  console.log('Building the demo application with isolated public configuration only.');
  await command('npm',['run','build'],{env:{...environment,NODE_OPTIONS:'--max-old-space-size=1536',NEXT_TURBOPACK_EXPERIMENTAL_USE_SYSTEM_TLS_CERTS:'1'}});
  await command('systemd-run',[
    '--unit=salessetu-customer-demo','--collect',
    `--property=WorkingDirectory=${sourceRoot}`,
    '--property=MemoryMax=768M','--property=CPUQuota=75%',
    `--property=EnvironmentFile=${join(STAGE_ROOT,'app.env')}`,
    '--setenv=NODE_ENV=production',
    process.execPath,join(sourceRoot,'node_modules/next/dist/bin/next'),'start','--hostname','127.0.0.1','--port','55300',
  ]);
  let ready = false;
  for (let attempt=0;attempt<40;attempt++) {
    try { const response = await fetch('http://127.0.0.1:55300/login',{redirect:'manual',signal:AbortSignal.timeout(2000)}); if(response.status===200){ready=true;break;} }
    catch { /* Wait for this newly created unit only. */ }
    await new Promise(accept=>setTimeout(accept,500));
  }
  if (!ready) throw new Error('Private app login page did not become ready.');
  const blocked = await fetch('http://127.0.0.1:55300/api/private-demo-check',{redirect:'manual',signal:AbortSignal.timeout(2000)});
  if (blocked.status !== 403) throw new Error('Demo outbound API guard failed.');
  console.log('Private login page verified; API guard verified. App URL is server-loopback-only: http://127.0.0.1:55300/login');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  preparePrivateStage().then(()=>startPrivateApp()).catch(error=>{console.error(error.message);process.exitCode=1;});
}
