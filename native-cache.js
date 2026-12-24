(() => {
  const proto = XMLHttpRequest.prototype;
  const open = proto.open, send = proto.send, abort = proto.abort;
  const pending = new WeakMap();
  let cache;
  const ttl = 15 * 60 * 1000;
  document.addEventListener('nf-invalidate',()=>{cache=null;});
  document.addEventListener('click',e=>{
    if(e.target.closest?.('[role="dialog"] button:not(.nf-action)') &&
       !e.target.closest('button').querySelector('svg')) cache=null;
  },true);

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

  function match(method,addr,async) {
    if(String(method).toUpperCase()!=='GET' || async===false || !String(addr).includes('/following/')) return;
    const url=new URL(addr,location.href);
    if(url.origin!==location.origin || !/^\/api\/v1\/friendships\/\d+\/following\/$/.test(url.pathname) ||
       [...url.searchParams.keys()].some(k=>k!=='count') ||
       !document.querySelector('header a[href*="/accounts/edit"]')) return;
    const {total}=profileStats();
    if(!total || total>500) return;
    return {url,total,key:location.pathname+url.pathname+':'+total};
  }

  proto.open=function(method,addr,...rest) {
    if (String(method).toUpperCase()!=='GET' && /\/friendships\/(create|destroy)\//.test(String(addr))) cache=null;
    const previous=pending.get(this);
    if(previous?.virtual) for(const k of previous.fields) delete this[k];
    pending.delete(this);
    const req=match(method,addr,rest[0]);
    if(req) {
      req.url.searchParams.set('count',String(Math.min(200,req.total)));
      req.url.searchParams.set('order','date_followed_latest');
      addr=req.url.href;
      pending.set(this,req);
    }
    return open.call(this,method,addr,...rest);
  };
  proto.abort=function() {
    pending.delete(this);
    return abort.call(this);
  };
  proto.send=function(...args) {
    const req=pending.get(this);
    if(!req || !['','text','json'].includes(this.responseType)) return send.apply(this,args);
    if(cache?.key===req.key && Date.now()-cache.time<ttl) {
      const hit=cache;
      req.virtual=true;
      const json=this.responseType==='json';
      const values={status:200,statusText:'OK',responseURL:req.url.href,readyState:4,
        response:json?JSON.parse(hit.body):hit.body,responseText:hit.body,
        getResponseHeader:name=>name.toLowerCase()==='content-type'?'application/json':null,
        getAllResponseHeaders:()=> 'content-type: application/json\r\n'};
      req.fields=Object.keys(values);
      setTimeout(()=>{
        if(pending.get(this)!==req) return;
        for(const [k,value] of Object.entries(values)) Object.defineProperty(this,k,{value,configurable:true});
        for(const type of ['readystatechange','load','loadend']) {
          if(pending.get(this)===req) this.dispatchEvent(new ProgressEvent(type));
        }
      },0);
      return;
    }
    this.addEventListener('load',()=>{
      if(this.status!==200 || pending.get(this)!==req) return;
      try {
        const body=this.responseType==='json'?JSON.stringify(this.response):this.responseText;
        const data=JSON.parse(body);
        if(data.status==='ok' && data.users.length===req.total &&
           new Set(data.users.map(u=>u.username.toLowerCase())).size===req.total &&
           !data.next_max_id && !data.has_more) cache={key:req.key,body,time:Date.now()};
      } catch {}
    },{once:true});
    return send.apply(this,args);
  };
})();
