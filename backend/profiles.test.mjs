import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createProfiles } from './profiles.mjs';
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
function setup(t) { const dir=fs.mkdtempSync(path.join(os.tmpdir(),'poker-profiles-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return {dir,profiles:createProfiles(dir)}; }
test('fresh installation is empty; configured names and avatars survive reopening without exposing image data in roster',t=>{
 const {dir,profiles}=setup(t);assert.deepEqual(profiles.list(),[]);
 const a=profiles.add({name:' 示例玩家 ',avatar:png});const b=profiles.add({name:'朋友乙'});
 const reopened=createProfiles(dir);assert.equal(reopened.list().length,2);assert.equal(reopened.find(a.id).name,'示例玩家');assert.equal(reopened.find(a.id).avatar,a.avatar);
 assert.equal(reopened.image(a.id).type,'image/png');assert.deepEqual(reopened.image(a.id).bytes,Buffer.from(png.split(',')[1],'base64'));
 assert.equal(reopened.image(b.id).type,'image/svg+xml');assert.equal(reopened.image('unknown'),null);
 assert.ok(!JSON.stringify(reopened.list()).includes('avatarData'));assert.ok(!JSON.stringify(reopened.list()).includes('base64'));
});
test('invalid, duplicate, oversized and executable avatar input does not change roster',t=>{
 const {profiles}=setup(t);profiles.add({name:'Alice'});
 for(const input of [{name:''},{name:'a'.repeat(17)},{name:'alice'},{name:'坏\n名'},{name:'SVG',avatar:'data:image/svg+xml;base64,PHN2Zz4='},{name:'假PNG',avatar:'data:image/png;base64,YWJj'},{name:'大图',avatar:'data:image/png;base64,'+'A'.repeat(360000)}])assert.throws(()=>profiles.add(input));
 assert.equal(profiles.list().length,1);
});
test('damaged roster is not silently overwritten',t=>{const {dir,profiles}=setup(t);fs.writeFileSync(path.join(dir,'players.json'),'broken');assert.throws(()=>profiles.add({name:'示例'}));assert.equal(fs.readFileSync(path.join(dir,'players.json'),'utf8'),'broken');});
