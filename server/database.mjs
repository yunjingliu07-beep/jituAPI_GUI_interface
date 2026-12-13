import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,readFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';

// Migrations run before the listener starts, never during an HTTP request.
const migrations=[
 ['0000_studio','users','password_hash'],
 ['0001_conversations','tasks','conversation_id'],
 ['0002_task_references','tasks','reference_files'],
 ['0003_account_workflow','users','onboarding_completed_at'],
 ['0004_updates_storage','users','last_seen_release'],
 ['0005_invitations','users','role'],
 ['0006_owner_activity','api_activity','task_id'],
 ['0007_account_storage_limit','account_storage','limit_bytes'],
 ['0008_generated_results','tasks','result_files'],
 ['0009_storage_quota_3gb',null,null],
 ['0010_canvas','conversations','canvas_layout'],
 ['0011_canvas_node_deletion','tasks','deleted_result_mask'],
 ['0012_workspace_history','conversations','workspace'],
 ['0013_toapis','tasks','provider']
];
export function databaseFile(directory){return resolve(directory,'studio.sqlite');}
export function migrate(directory){
 mkdirSync(directory,{recursive:true,mode:0o700});
 const db=new DatabaseSync(databaseFile(directory));
 try{
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;');
  for(const [name,table,column] of migrations){
   const applied=table
    ?db.prepare(`PRAGMA table_info(${table})`).all().some(c=>c.name===column)
    :db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='app_data_migrations'").get()&&db.prepare('SELECT 1 FROM app_data_migrations WHERE name=?').get(name);
   if(applied)continue;
   db.exec('BEGIN IMMEDIATE');
   try{db.exec(readFileSync(new URL(`../drizzle/${name}.sql`,import.meta.url),'utf8'));db.exec('COMMIT');}
   catch(error){db.exec('ROLLBACK');throw error;}
  }
 }finally{db.close();}
}
export function openDatabase(directory){
 if(!existsSync(databaseFile(directory)))throw new Error('Apply database migrations before starting the service.');
 const raw=new DatabaseSync(databaseFile(directory),{open:true});
 raw.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
 // Fail closed when someone starts the service before applying its schema.
 raw.prepare('SELECT password_hash,onboarding_completed_at,selected_api_id,last_seen_release,role,invitation_id FROM users LIMIT 0').all();
 raw.prepare('SELECT reference_files,references_ready,api_profile_id,api_key_hash,result_files,result_count,results_ready,result_error,deleted_result_mask,provider,upstream_expires_at,upstream_media,upstream_billing,next_upstream_query FROM tasks LIMIT 0').all();
 raw.prepare('SELECT provider FROM api_profiles LIMIT 0').all();
 raw.prepare('SELECT user_id,bucket,object_key FROM canvas_file_deletions LIMIT 0').all();
 raw.prepare('SELECT canvas_layout,pinned,deleted_at,workspace FROM conversations LIMIT 0').all();
 raw.prepare('SELECT notice_revision,limit_bytes FROM account_storage LIMIT 0').all();
 if(!raw.prepare("SELECT 1 FROM app_data_migrations WHERE name='0009_storage_quota_3gb'").get())throw new Error('Apply database migrations before starting the service.');
 raw.prepare('SELECT code_hash,used_by FROM registration_invitations LIMIT 0').all();
 raw.prepare('SELECT task_id,source,outcome FROM api_activity LIMIT 0').all();
 return {raw,batch(statements){raw.exec('BEGIN IMMEDIATE');try{const results=statements.map(s=>s._batchRun());raw.exec('COMMIT');return Promise.resolve(results);}catch(e){raw.exec('ROLLBACK');throw e;}},prepare(sql){let values=[];const statement=raw.prepare(sql);const query={
  _batchRun(){const r=statement.run(...values);return {success:true,meta:{changes:r.changes}};},
  bind(...args){values=args;return query;},
  async first(){return statement.get(...values)||null;},
  async all(){return {results:statement.all(...values)};},
  async run(){const result=statement.run(...values);return {success:true,meta:{changes:result.changes}};}
 };return query;}};
}
