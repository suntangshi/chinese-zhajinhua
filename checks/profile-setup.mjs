import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import assert from 'node:assert/strict';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'poker-profile-ui-'));
const base='http://127.0.0.1:5297';let child,browser;
const boot=async()=>{child=spawn(process.execPath,['backend/server.mjs'],{env:{...process.env,PORT:'5297',BIND_HOST:'127.0.0.1',DATABASE_PATH:path.join(dir,'poker.sqlite'),PROFILE_SOURCE_DIR:path.join(dir,'profiles'),ADMIN_PASSWORD_HASH:''},stdio:'ignore'});for(let i=0;i<60;i++){try{if((await fetch(base+'/health')).ok)return;}catch{}await new Promise(r=>setTimeout(r,100));}throw Error('boot failed');};
const stop=()=>new Promise(resolve=>{child.once('exit',resolve);child.kill();});
try {
 await boot();assert.deepEqual((await(await fetch(base+'/api/profiles')).json()).players,[]);
 browser=await chromium.launch({headless:true,...(process.env.BROWSER_CHANNEL?{channel:process.env.BROWSER_CHANNEL}:{})});
 const page=await browser.newPage({viewport:{width:390,height:844}});
 await page.goto(base);await page.getByLabel('新玩家昵称').fill('示例玩家');
 await page.getByLabel('新玩家头像').setInputFiles({name:'avatar.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')});
 await page.getByAltText('新玩家头像预览').waitFor();await page.getByRole('button',{name:'保存玩家',exact:true}).click();
 await page.getByText('已保存，可从玩家列表选择；还可以继续添加朋友。').waitFor();
 await page.reload();await page.getByRole('combobox',{name:'选择玩家头像'}).click();await page.getByRole('option',{name:'示例玩家'}).click();
 const players=(await(await fetch(base+'/api/profiles')).json()).players;assert.equal(players.length,1);
 const image=await fetch(base+players[0].avatar);assert.equal(image.headers.get('content-type'),'image/png');
 for(const [data,origin,status] of [[{name:'拒绝跨站'},'https://other.example',403],[{name:'拒绝无效头像',avatar:'data:image/svg+xml;base64,PHN2Zz4='},base,400]]){
 const response=await fetch(base+'/api/profiles',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body:JSON.stringify(data)});assert.equal(response.status,status);}
 await page.getByRole('button',{name:'创建牌桌',exact:true}).click();await page.locator('.table').waitFor();
 await stop();await boot();assert.deepEqual((await(await fetch(base+'/api/profiles')).json()).players,players);
 console.log('PASS: empty install, mobile upload/save/reload/dropdown, avatar API, request validation, game entry, restart persistence');
} finally {await browser?.close();if(child?.exitCode===null)await stop();fs.rmSync(dir,{recursive:true,force:true});}
