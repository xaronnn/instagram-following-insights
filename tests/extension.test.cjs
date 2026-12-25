const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const read = name => fs.readFileSync(name,'utf8');
const source = read('content.js');
const manifest = JSON.parse(read('manifest.json'));
test('extension assets and scope',()=>{
  assert.deepEqual(manifest.permissions,['storage']);
  for(const block of manifest.content_scripts){
    assert.deepEqual(block.matches,['https://www.instagram.com/*','https://instagram.com/*']);
    for(const file of block.js) new vm.Script(read(file));
    for(const file of block.css||[]) assert.ok(read(file).length);
  }
  for(const [size,file] of Object.entries(manifest.icons))
    assert.equal(fs.readFileSync(file).readUInt32BE(16),Number(size));
});
for(const file of ['content.js','native-cache.js']){
  const code=read(file);
  const stats=code.slice(code.indexOf('  function parseCount'),code.indexOf('\n  }',code.indexOf('  function profileStats'))+4);
  test(file+' reads profile links without matching language labels',()=>{
    for(const text of ['201 following','201 takip','Siguiendo a 201','201 abonnements','フォロー中201人','يتابع ٢٠١','२०१ फॉलोइंग','２０１ 人']){
      const pair=['62 followers',text].map(innerText=>({innerText,querySelector:()=>null}));
      pair[0].parentElement={parentElement:{querySelectorAll:()=>pair}};
      const context={document:{querySelectorAll:()=>pair}};
      const data=vm.runInNewContext(stats+';profileStats()',context);
      assert.equal(data.total,201);
      assert.equal(data.fans,62);
      assert.equal(data.link,pair[1]);
      assert.equal(data.followers,pair[0]);
    }
    for(const label of ['2.5K followers','1M followers','N/A','3,4 mil'])
      assert.ok(Number.isNaN(vm.runInNewContext(stats+';parseCount(label)',{label})));
  });
}
test('comparison matches IDs and normalized names',()=>{
  const code=source.slice(source.indexOf('  function compare'),source.indexOf('  const stamp'));
  const compare=vm.runInNewContext(code+';compare');
  const users=new Map([['1',{username:'A'}],['2',{username:'b'}],['3',{username:'c',is_verified:true}]]);
  const result=compare(users,new Map([['4',{username:'a'}],['2',{username:'renamed'}]]));
  assert.deepEqual(Array.from(result.rows,r=>r.back),[true,true,false]);
  assert.equal(result.rows[2].verified,true);
});
test('relative time',()=>{
  const ago=vm.runInNewContext(source.slice(source.indexOf('  function ago'),source.indexOf('  function updateAge'))+';ago');
  assert.equal(ago(0,0),'just now');
  assert.equal(ago(0,300000),'5m ago');
  assert.equal(ago(0,86400000),'1d ago');
});
test('localized Following opens, Followers does not',()=>{
  let click;
  const link={},followers={},dialog={innerText:'Seguidos',querySelector:()=>({})};
  const ctx={document:{addEventListener:(_,fn)=>click=fn,querySelectorAll:()=>[dialog]},
    location:{pathname:'/sample/'},profileStats:()=>({link,followers})};
  vm.runInNewContext(source.slice(source.indexOf('  let active,opening'),source.indexOf('  const path =')),ctx);
  const select=source.slice(source.indexOf('    const clicked='),source.indexOf('    const own=',source.indexOf('    const clicked=')))+';return d';
  click({target:{closest:()=>link}});
  assert.equal(vm.runInNewContext('(()=>{'+select+'})()',ctx),dialog);
  dialog.innerText='Seguidores';
  click({target:{closest:()=>followers}});
  assert.equal(vm.runInNewContext('(()=>{'+select+'})()',ctx),undefined);
});
test('native cache reuses only complete lists until expiry',()=>{
  let now=0,requests=0,complete=true;
  class XHR extends EventTarget {
    open(method,url){this.url=url}
    send(){
      requests++;
      this.status=200;
      this.responseText=JSON.stringify({status:'ok',users:complete?[{username:'sample'}]:[]});
      this.dispatchEvent(new Event('load'));
    }
  }
  const pair=['5 seguidores','1 seguido'].map(innerText=>({innerText,querySelector:()=>null}));
  pair[0].parentElement={parentElement:{querySelectorAll:()=>pair}};
  const document={addEventListener(){},querySelector:()=>true,querySelectorAll:()=>pair};
  vm.runInNewContext(read('native-cache.js'),{document,XMLHttpRequest:XHR,URL,ProgressEvent:Event,
    setTimeout:fn=>fn(),Date:{now:()=>now},location:new URL('https://www.instagram.com/example/')});
  function load(){
    const x=new XHR(); x.responseType=''; x.open('GET','/api/v1/friendships/1/following/?count=12'); x.send();
    return JSON.parse(x.responseText).users.length;
  }
  load(); assert.equal(load(),1); assert.equal(requests,1);
  now=900001; complete=false; load(); load(); assert.equal(requests,3);
});
test('profile labels require a verified negative and share list updates',()=>{
  const {showProfile,profile}=vm.runInNewContext(source.slice(source.indexOf('  let profile;'),source.indexOf('  function profileCheck'))+
    ';profile={name:"sample",bar:{},label:{},info:{},update:{}};({showProfile,profile})',{ago:()=>'now'});
  const snapshot={version:3,rows:[{username:'Sample',back:false}]};
  showProfile(profile,snapshot);
  assert.equal(profile.label.textContent,"Doesn't follow you");
  snapshot.rows[0].back=true;
  showProfile(profile,snapshot);
  assert.equal(profile.label.textContent,'');
  snapshot.rows=[];
  showProfile(profile,snapshot);
  assert.equal(profile.label.textContent,'');
  assert.equal(profile.bar.hidden,false);
  snapshot.profiles={sample:{username:'sample',back:false,checked:1}};
  showProfile(profile,snapshot);
  assert.equal(profile.label.textContent,"Doesn't follow you");
  showProfile(profile,undefined);
  assert.equal(profile.bar.hidden,true);
});
