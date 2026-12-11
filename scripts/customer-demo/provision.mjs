import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { assertStagingInput, buildDemoSeedSQL, schemaPreflightSQL, DEMO_EMAIL, DEMO_ORG, DEMO_PERMISSIONS } from './contract.mjs';

/** psql receives connection credentials through its environment, not argv. */
export function sqlConnectionEnvironment(database) {
  return {
    ...process.env,
    PGHOST: database.hostname.replace(/^\[|\]$/g,''),
    PGPORT: database.port || '5432',
    PGUSER: decodeURIComponent(database.username),
    PGPASSWORD: decodeURIComponent(database.password),
    PGDATABASE: decodeURIComponent(database.pathname.slice(1)),
    PGSSLMODE: database.searchParams.get('sslmode') || (['localhost','127.0.0.1','[::1]'].includes(database.hostname)?'disable':'require'),
    PGCONNECT_TIMEOUT: '10',
    PGOPTIONS: '-c statement_timeout=30000 -c lock_timeout=5000',
  };
}

export function runSql(database, sql) {
  return new Promise((resolve,reject)=>{
    const child=spawn('psql',['-X','--no-psqlrc','--set','ON_ERROR_STOP=1','--tuples-only','--no-align'],{env:sqlConnectionEnvironment(database),stdio:['pipe','pipe','pipe']});
    let output='',errors='';
    child.stdout.on('data',chunk=>{output+=chunk.toString();});
    child.stderr.on('data',chunk=>{errors+=chunk.toString();});
    child.on('error',()=>reject(new Error('psql is required on the staging operator machine.')));
    child.on('close',code=>code===0?resolve(output.trim()):reject(new Error('Staging SQL check failed: '+errors.replace(/postgres(?:ql)?:\/\/\S+/g,'[redacted connection]').slice(-1200))));
    child.stdin.end(sql);
  });
}

export async function provisionCustomerDemo(input, dependencies={}) {
  const target=assertStagingInput(input);
  if (!input.password) throw new Error('Provide a unique demo password through stdin; it is never printed or committed.');
  const sql=dependencies.runSql||runSql;
  const clientFactory=dependencies.createClient||createClient;
  // Database identity, schema and RLS are checked before any Auth mutation.
  await sql(target.database,schemaPreflightSQL(target.databaseName));
  const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
  const admin=clientFactory(target.api.origin,input.serviceKey,options);
  let existing=null;
  for(let page=1;page<=100;page++) {
    const {data,error}=await admin.auth.admin.listUsers({page,perPage:100});
    if(error) throw new Error('Unable to inspect staging Auth users.');
    existing=data.users.find(user=>user.email?.toLowerCase()===DEMO_EMAIL);
    if(existing||data.users.length<100)break;
    if(page===100)throw new Error('Staging Auth inventory is unexpectedly large; stopping.');
  }
  if(existing && (existing.app_metadata?.customer_demo!==true||existing.app_metadata?.customer_demo_workspace_id!==DEMO_ORG)) throw new Error('The demo email belongs to an unmarked user; no account was changed.');
  const client=clientFactory(target.api.origin,input.publishableKey,options);
  if(existing) {
    const {error}=await client.auth.signInWithPassword({email:DEMO_EMAIL,password:input.password});
    if(error)throw new Error('Existing demo credentials did not match. No password was reset.');
    await client.auth.signOut();
  }
  let user=existing;
  if(!user) {
    const {data,error}=await admin.auth.admin.createUser({email:DEMO_EMAIL,password:input.password,email_confirm:true,app_metadata:{customer_demo:true,customer_demo_workspace_id:DEMO_ORG},user_metadata:{display_name:'Demo Sales Advisor'}});
    if(error||!data.user)throw new Error('Creating the isolated staging demo Auth user failed.');
    user=data.user;
  }
  // The seed transaction independently verifies this Auth user is in the SAME
  // database and has no other tenant membership, ownership or elevated role.
  await sql(target.database,buildDemoSeedSQL(user.id,target.databaseName));
  const {data:login,error:loginError}=await client.auth.signInWithPassword({email:DEMO_EMAIL,password:input.password});
  if(loginError||login.user?.id!==user.id)throw new Error('Demo login verification failed.');
  try {
    const {data:organizations,error:orgError}=await client.from('organizations').select('id');
    if(orgError||organizations.length!==1||organizations[0].id!==DEMO_ORG)throw new Error('Demo tenant isolation verification failed.');
    const {data:permissions,error:permissionError}=await client.rpc('get_my_organization_permissions',{p_organization_id:DEMO_ORG});
    const codes=new Set((permissions||[]).map(p=>p.permission_code));
    if(permissionError||codes.size!==DEMO_PERMISSIONS.length||DEMO_PERMISSIONS.some(p=>!codes.has(p)))throw new Error('Restricted demo permissions verification failed.');
    const {data:leads,error:leadError}=await client.from('leads').select('id,organization_id').eq('organization_id',DEMO_ORG);
    if(leadError||leads.length<10||leads.some(l=>l.organization_id!==DEMO_ORG))throw new Error('Sample lead verification failed.');
    const {data:foreign,error:foreignError}=await client.from('leads').select('id').neq('organization_id',DEMO_ORG).limit(1);
    if(foreignError||foreign.length)throw new Error('Cross-tenant lead visibility verification failed.');
    return {status:'verified',email:DEMO_EMAIL,userId:user.id,organizationId:DEMO_ORG,restrictedPermissions:codes.size,sampleLeads:leads.length,existingAccount:Boolean(existing)};
  } finally { await client.auth.signOut(); }
}

async function main() {
  let content='';
  for await(const chunk of process.stdin){content+=chunk;if(content.length>32768)throw new Error('Staging input exceeds the permitted size.');}
  const input=JSON.parse(content);
  const result=await provisionCustomerDemo(input);
  process.stdout.write(JSON.stringify(result)+'\n');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) main().catch(error=>{console.error(error.message);process.exitCode=1;});
