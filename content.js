(() => {
  'use strict';
  function parseCount(value) {
    const text=value.replace(/[٠-٩۰-۹०-९０-９]/g,ch=>String(ch.charCodeAt(0)-
      (ch>='０'?65296:ch>='०'?2406:ch>='۰'?1776:1632)));
    const parts=text.match(/\d+(?:[.,\s\u066c'’]\d+)*/g);
    if(parts?.length!==1 || !/^\d+(?:[.,\s\u066c'’]\d{3})*$/.test(parts[0])) return NaN;
    if(/\d\s*(?:[kmb]\b|万|億|천|만|тыс|mil\b|mio\b)/i.test(text)) return NaN;
    return Number(parts[0].replace(/\D/g,''));
  }

  function profileStats() {
    for(const a of document.querySelectorAll('header a[href="#"],header a[href$="/followers/"]')) {
      const pair=a.parentElement.parentElement.querySelectorAll('a');
      if(pair.length!==2 || pair[0]!==a) continue;
      const [fans,total]=Array.from(pair,x=>parseCount(x.querySelector('[title]')?.title || x.innerText));
      if(Number.isFinite(fans) && Number.isFinite(total)) return {fans,total,link:pair[1],followers:pair[0]};
    }
    return {};
  }

  let active,opening;
  document.addEventListener('click',e=>{
    const a=e.target.closest?.('header a');
    if(!a) return;
    const stats=profileStats();
    opening=a===stats.link ? {route:location.pathname,until:Date.now()+15000} : null;
  },true);
  const path = /\/api\/v1\/friendships\/(\d+)\/following\/$/;
  const resources = () => performance.getEntriesByType('resource')
    .map(e => new URL(e.name)).filter(u => u.origin === location.origin && path.test(u.pathname));
  let latest = resources().at(-1);
  new PerformanceObserver(list => {
    for (const e of list.getEntries()) {
      const u = new URL(e.name);
      if (u.origin === location.origin && path.test(u.pathname)) {
        latest=u;
        if(document.querySelector('header a[href*="/accounts/edit"]')) { preload(); schedule(); }
      }
    }
  }).observe({entryTypes:['resource']});

  const db = chrome.storage.local;
  let hotKey, hotRead;
  function preload() {
    if (!latest) return;
    const key='nf:'+location.pathname.split('/')[1].toLowerCase()+':'+latest.pathname.match(path)[1];
    if(key!==hotKey) {
      hotKey=key;
      hotRead=db.get(key).then(r=>r[key]).catch(()=>{ hotKey=null; return null; });
    }
    return hotRead;
  }
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area==='local' && profile?.key && changes[profile.key]) showProfile(profile,changes[profile.key].newValue);
    if(area!=='local' || !changes[hotKey]) return;
    const snapshot=changes[hotKey].newValue;
    hotRead=Promise.resolve(snapshot);
    if(active?.key===hotKey && !active.busy && snapshot?.version===3) draw(active,snapshot);
  });

  async function request(url, signal) {
    signal.throwIfAborted();
    const res = await fetch(url,{signal,cache:'no-store',redirect:'error',
      headers:{'X-IG-App-ID':'936619743392459'}});
    if (!res.ok || !res.headers.get('content-type')?.includes('json')) {
      throw Error('Instagram unavailable ('+res.status+').');
    }
    const data = await res.json();
    if (data.status !== 'ok') throw Error('Unexpected response.');
    return data;
  }

  async function refresh(s, target, initial=false) {
    if (s.busy) return;
    s.busy = true;
    const {key,signal,info} = s;
    try {
      await navigator.locks.request('ig-nf-refresh',{ifAvailable:true},async lock=>{
        if (!lock) throw Error('Refresh in progress.');
        const saved = await db.get([key,'limits']);
        if (initial && saved[key]?.version===3) return draw(s,saved[key]);
        const limits = saved.limits || {};
        const until = Math.max(limits.next || 0, target ? 0 : limits.full || 0);
        if (until > Date.now()) throw Error('Try again at '+stamp(until));
        signal.throwIfAborted();
        const old = saved[key];
        if (target && !s.dots && !old?.rows.some(r=>r.id===target.id)) throw Error('Account not found.');
        limits.next = Date.now()+60000;
        if (!target) limits.full = Date.now()+1800000;
        await db.set({limits});
        if(!target) document.dispatchEvent(new Event('nf-invalidate'));
        info.textContent = target ? 'Checking profile…' : 'Checking following…';
        let snapshot;
        try {
          if (target) {
            const fans=await read(s.id,'followers',s.fans ?? null,signal);
            const back=fans.has(target.id) || [...fans.values()].some(u=>
              aliases(u).includes(target.id) || u.username.toLowerCase()===target.username.toLowerCase());
            const checked=Date.now();
            snapshot=target.id
              ? {...old,rows:old.rows.map(r=>r.id===target.id ? {...r,back,checked} : r)}
              : {...old,profiles:{...old.profiles,[target.username]:{username:target.username,back,checked}}};
          } else {
            const following = await read(s.id,'following',s.total,signal);
            info.textContent = 'Checking followers…';
            const followers = await read(s.id,'followers',s.fans,signal);
            snapshot = compare(following,followers);
          }
        } catch (err) {
          if (!signal.aborted) await db.set({limits:{...limits,next:Date.now()+3600000}});
          throw err;
        }
        signal.throwIfAborted();
        await db.set({[key]:snapshot});
        draw(s,snapshot);

      });
    } catch(err) {
      if (!signal.aborted) {
        s.error=true;
        info.textContent=err.message;
      }
    } finally { s.busy = false; if(active===s) schedule(); }
  }

  function compare(following,followers) {
    const names = new Set([...followers.values()].map(u=>u.username.toLowerCase()));
    const ids = new Set([...followers.values()].flatMap(aliases));
    return {version:3,time:Date.now(),rows:[...following].map(([id,u])=>{
      const match = followers.has(id) || aliases(u).some(k=>ids.has(k)) ||
        names.has(u.username.toLowerCase());
      const direct = u.friendship_status?.followed_by ?? u.follows_viewer;
      return {id,username:u.username,verified:u.is_verified,
        back:match || direct===true ? true : direct==null || direct===false ? false : null};
    })};
  }
  function aliases(u) {
    return [u.pk_id,u.pk,u.id].filter(k=>typeof k==='string' || Number.isSafeInteger(k))
      .map(String).filter(k=>/^[1-9]\d*$/.test(k));
  }

  const stamp = time => new Date(time).toLocaleString('en-US',{dateStyle:'short',timeStyle:'short'});
  async function read(id, kind, count, signal) {
    const users = new Map(), seen = new Set();
    let cursor = '';
    do {
      if (seen.has(cursor)) throw Error('cursor');
      seen.add(cursor);
      const url = new URL('/api/v1/friendships/'+id+'/'+kind+'/', location.origin);
      url.searchParams.set('count',String(Math.min(count ?? 100, 200)));
      if (kind==='following') url.searchParams.set('order','date_followed_latest');
      if (cursor) url.searchParams.set('max_id',cursor);
      if (seen.size > 15) throw Error('Page limit reached.');
      if (kind==='followers' || cursor) await new Promise(resolve=>setTimeout(resolve,2500));
      const data = await request(url,signal);
      if (data.status !== 'ok' || !Array.isArray(data.users)) throw Error('data');
      for (const u of data.users) {
        const key = aliases(u)[0];
        if (!key || !/^[\w.]+$/.test(u.username)) throw Error('user');
        users.set(String(key),u);
      }
      cursor = data.next_max_id;
      if(!cursor && (data.has_more || (kind==='followers' && data.should_limit_list_of_followers))) throw Error('Incomplete list');
    } while (cursor && (count===null || users.size < count));
    if (new Set([...users.values()].map(u=>u.username.toLowerCase())).size !== users.size)
      throw Error('Duplicate username');
    if (count!==null && users.size !== count) throw Error(kind+' '+users.size+'/'+count);
    return users;
  }

  function button(label, action) {
    const b=document.createElement('button');
    b.type='button';
    b.className='nf-action';
    b.textContent=label;
    b.onclick=e=>{ e.stopPropagation(); if(e.isTrusted) action(); };
    return b;
  }

  function refreshIcon(name,action) {
    const update=button('',action);
    update.title='Refresh @'+name;
    update.setAttribute('aria-label',update.title);
    const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');
    icon.setAttribute('viewBox','0 0 24 24');
    icon.setAttribute('aria-hidden','true');
    const path=document.createElementNS(icon.namespaceURI,'path');
    path.setAttribute('d','M20 5v6h-6 M20 11a8 8 0 1 0-2 6.4');
    icon.append(path);
    update.append(icon);
    return update;
  }

  let profile;
  function profileTarget(snapshot,name) {
    if(snapshot?.version!==3) return;
    return snapshot.rows.find(r=>r.username.toLowerCase()===name) ??
      (Object.hasOwn(snapshot.profiles || {},name) ? snapshot.profiles[name] : {username:name});
  }

  function showProfile(s,data) {
    if(profile!==s) return;
    const target=profileTarget(data,s.name);
    s.target=target;
    s.label.textContent=target?.back===false ? "Doesn't follow you" : '';
    s.bar.hidden=!target;
    s.info.textContent='';
    if(target) s.update.title='Refresh @'+s.name+(typeof target.back==='boolean' ?
      ' · Checked '+ago(target.checked || data.time) : '');
  }

  function profileCheck() {
    const name=location.pathname.match(/^\/([\w.]+)\/?$/)?.[1].toLowerCase();
    const header=name ? document.querySelector('header') : null;
    const own=header?.querySelector('a[href*="/accounts/edit"]');
    const links=header && !own ? [...document.querySelectorAll('a[href^="/"] img')]
      .map(img=>img.closest('a')).filter(a=>!a.closest('main,header,[role=dialog]') && /^\/[\w.]+\/$/.test(a.pathname)) : [];
    const owners=new Set(links.map(a=>a.pathname.split('/')[1].toLowerCase()));
    const owner=owners.size===1 && [...owners][0];
    const dots=header && [...header.querySelectorAll('svg')].find(svg=>svg.querySelectorAll('circle').length===3)?.closest('button,[role=button]');
    const following=header?.querySelector('button svg[width="12"]') ||
      [...(header?.querySelectorAll('button')||[])].some(b=>/^(following|takiptesin)$/i.test(b.innerText.trim()));
    const valid=owner && owner!==name && dots && following &&
      [...header.querySelectorAll('h1,h2,[role=heading]')].some(h=>h.textContent.trim().toLowerCase()===name);
    if(profile && (!valid || profile.name!==name || profile.owner!==owner || profile.dots!==dots || !profile.bar.isConnected)) {
      profile.controller.abort();
      profile.bar.remove();
      profile=null;
    }
    if(!valid || profile) return;
    const bar=document.createElement('span');
    bar.className='nf-profile';
    bar.hidden=true;
    const label=document.createElement('span'),info=document.createElement('span');
    info.role='status';
    const controller=new AbortController();
    const s=profile={name,owner,dots,bar,label,info,controller,signal:controller.signal};
    const update=s.update=refreshIcon(name,async()=>{
      if(!s.target || s.busy) return;
      update.disabled=true;
      await refresh(s,s.target);
      update.disabled=false;
    });
    bar.append(label,update,info);
    dots.after(bar);
    (async()=>{
      const keys=db.getKeys ? await db.getKeys() : Object.keys(await db.get(null));
      const matches=keys.filter(k=>k.startsWith('nf:'+owner+':') && /^\d+$/.test(k.split(':')[2]));
      if(matches.length!==1 || profile!==s) return;
      s.key=matches[0];
      s.id=s.key.split(':')[2];
      showProfile(s,(await db.get(s.key))[s.key]);
    })().catch(()=>{bar.hidden=true;});
  }

  function draw(s,data) {
    if(s.dots) return showProfile(s,data);
    s.time=data.time;
    s.error=false;
    updateAge(s);
    s.rows=new Map(data.rows.map(u=>[u.username.toLowerCase(),u]));
    s.info.textContent='';
    decorate(s);
  }

  function ago(time,now=Date.now()) {
    const minutes=Math.floor((now-time)/60000);
    if(minutes<1) return 'just now';
    if(minutes<60) return minutes+'m ago';
    if(minutes<1440) return Math.floor(minutes/60)+'h ago';
    return Math.floor(minutes/1440)+'d ago';
  }
  function updateAge(s) {
    if(!s?.time) return;
    const label='Checked '+ago(s.time);
    if(s.age.textContent!==label) s.age.textContent=label;
    s.age.title='Last full check: '+stamp(s.time);
  }

  function resetRow(row) {
    row.style.removeProperty('order');
    row.removeAttribute('data-nf');
    row.querySelectorAll('.nf-line').forEach(el=>el.classList.remove('nf-line'));
    row.querySelectorAll('.nf-extra').forEach(el=>el.remove());
  }

  function decorate(s) {
    let count=0;
    for(const row of s.list.children) {
      const a=[...row.querySelectorAll('a[href]')].find(a=>/^\/[\w.]+\/?$/.test(a.pathname));
      const name=a?.pathname.split('/')[1].toLowerCase();
      const u=s.rows?.get(name);
      if(name) count++;
      if(!u || s.input.value || !row.querySelector('img')) {
        if(row.dataset.nf) resetRow(row);
        continue;
      }
      const verified=!!row.querySelector('svg[aria-label]:not(.nf-action svg)[viewBox="0 0 40 40"]') || !!row.querySelector('svg[aria-label="Verified" i],svg[aria-label="Doğrulanmış" i]') || u.verified===true;
      const rank=u.back===false ? (verified?1:0) : 2;
      const key=name+'-'+rank;
      if(row.dataset.nf===key && row.querySelector('.nf-extra')) continue;
      resetRow(row);
      row.dataset.nf=key;
      row.style.order=String(rank-3);
      const follow=row.querySelector('button:not(.nf-action)');
      let line=row.querySelector('img');
      if(!follow) continue;
      while(line!==row && !line.contains(follow)) line=line.parentElement;
      if(line.children.length!==3 || !line.lastElementChild.contains(follow)) continue;
      line.classList.add('nf-line');
      const extra=document.createElement('div');
      extra.className='nf-extra';
      if(rank<2) extra.append("Doesn't follow you");
      const update=refreshIcon(name,()=>refresh(s,s.rows.get(name)));
      extra.append(update);
      line.insertBefore(extra,line.lastElementChild);
    }
    // Only bring Instagram's own pagination indicator into view.
    const marker=s.list.parentElement.nextElementSibling;
    if (!s.busy && !s.error && s.rows) {
      const label=s.input.value ? 'Search results' : count+' of '+s.total+' shown by Instagram';
      if(s.info.textContent!==label) s.info.textContent=label;
    }
    clearTimeout(s.timer);
    if(s.busy || s.error || !s.rows || document.hidden || s.marker) return;
    if(Date.now()<s.next) {
      s.timer=setTimeout(schedule,s.next-Date.now()+1);
      return;
    }
    if(!s.input.value && count<s.total && marker?.querySelector('[role="progressbar"]') &&
       !marker.querySelector('img') && s.lastCount!==count && Date.now()>=s.next && s.pages<15) {
      const rect=marker.getBoundingClientRect();
      const viewport=s.native.getBoundingClientRect();
      if(rect.top>viewport.bottom && viewport.height>0) {
        s.lastCount=count;
        s.next=Date.now()+2500;
        s.pages++;
        marker.style.transform='translateY('+Math.round(viewport.top+80-rect.top)+'px)';
        marker.style.opacity='0';
        marker.style.pointerEvents='none';
        s.marker=marker;
        setTimeout(()=>{restore(s); if(active===s) schedule();},1100);
      }
    }
  }

  function restore(s) {
    if(s.marker) {
      for(const k of ['transform','opacity','pointer-events']) s.marker.style.removeProperty(k);
      s.marker=null;
    }
  }

  function check() {
    profileCheck();
    const clicked=opening?.route===location.pathname && opening.until>Date.now();
    const d=[...document.querySelectorAll('[role=dialog]')].find(el=>
      ((clicked || active?.d===el) && el.querySelector("input")) || /^(Following|Takip edilenler|Takiptesin|Takip edilen)$/i.test(el.innerText.trim().split('\n')[0]));
    const own=document.querySelector('header a[href*="/accounts/edit"]');
    const input=d?.querySelector('input');
    if(active && (active.d!==d || !own || !active.bar.isConnected || !active.list.isConnected || active.route!==location.pathname)) {
      clearTimeout(active.timer);
      active.controller.abort();
      restore(active);
      active.bar.remove();
      active.list.querySelectorAll('[data-nf]').forEach(resetRow);
      active=null;
      opening=null;
    }
    if(!own || !input || !latest) return;
    if(active) return decorate(active);
    if(input.value) return;
    const list=[...d.querySelectorAll('div[style*="flex-direction: column"]')].find(el=>
      el.style.position==='relative' && el.querySelector('img') && el.querySelector('button'));
    if(!list) return;
    const native=list.parentElement.parentElement;
    if(native.contains(input)) return;
    const {total,fans}=profileStats();
    if(!total || !Number.isFinite(fans)) return;
    const bar=document.createElement('div');
    bar.className='nf-bar';
    const info=document.createElement('span');
    info.role='status';
    const id=latest.pathname.match(path)[1];
    const controller=new AbortController();
    const route=location.pathname;
    const key='nf:'+route.split('/')[1].toLowerCase()+':'+id;
    const s=active={d,input,native,list,bar,info,id,total,fans,controller,signal:controller.signal,
      route,key,pages:0,next:0};
    const status=document.createElement('div');
    status.className='nf-status';
    s.age=document.createElement('span');
    s.age.className='nf-age';
    status.append(info,s.age);
    bar.append(status,button('Refresh all',()=>refresh(s)));
    input.addEventListener('input',schedule,{signal:s.signal});
    native.before(bar);
    preload().then(data=>{
      if(active!==s) return;
      if(data?.version===3) draw(s,data);
      else if(data===null) info.textContent="Cache unavailable";
      else refresh(s,null,true);
    }).catch(()=>{info.textContent='Cache unavailable';});
  }
  let pending=false;
  function schedule() {
    if(pending) return;
    pending=true;
    requestAnimationFrame(()=>{pending=false; check();});
  }
  new MutationObserver(records=>{
    if(active && active.list.isConnected && active.bar.isConnected && active.route===location.pathname) {
      if(!records.some(r=>active.native.contains(r.target) &&
        !r.target.closest?.('.nf-extra') && [...r.addedNodes,...r.removedNodes].some(n=>!n.classList?.contains('nf-extra')))) return;
    } else if(!active && !profile && !document.querySelector('[role=dialog],header h2,header h1')) return;
    if(profile?.bar.isConnected && records.every(r=>profile.bar.contains(r.target))) return;
    schedule();
  }).observe(document.body,{childList:true,subtree:true});
  document.addEventListener('visibilitychange',schedule);
  setInterval(()=>updateAge(active),15000);
  if(document.querySelector('header a[href*="/accounts/edit"]')) preload();
  check();
})();
