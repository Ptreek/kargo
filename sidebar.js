// Real sidebar navigation for cafe/merchant/admin dashboards.
// Groups each top-level <h2> section (and everything until the next
// <h2>) into its own pane; the sidebar shows one pane at a time.
// Content before the first <h2> (plan line, KPIs, onboarding) becomes
// the Overview pane. Hash deep-links (#catalog, #ordersec, ...) keep
// working and select the matching pane. RTL-aware via logical CSS.
(function(){
  function init(){
    var main=document.querySelector('main');
    if(!main||main.dataset.sidebar)return;
    var heads=[].slice.call(main.querySelectorAll(':scope > h2, :scope > section > h2'));
    if(heads.length<2)return;
    main.dataset.sidebar='1';
    // Collect top-level blocks: walk main children, start a new pane at
    // each child that is an h2 or a section containing an h2.
    var panes=[],current={id:'overview',head:null,nodes:[]};
    panes.push(current);
    [].slice.call(main.children).forEach(function(node){
      if(node.classList&&node.classList.contains('secnav')){node.remove();return;}
      var h=node.tagName==='H2'?node:(node.querySelector?node.querySelector(':scope > h2'):null);
      if(h){
        var id=h.id||node.id||('sec'+panes.length);
        h.id=h.id||id;
        current={id:id,head:h,nodes:[]};
        panes.push(current);
      }
      current.nodes.push(node);
    });
    // Build layout: aside + content column inside main.
    var layout=document.createElement('div');layout.className='dashlayout';
    var aside=document.createElement('aside');aside.className='dashside';
    aside.setAttribute('aria-label','Dashboard sections');
    var toggle=document.createElement('button');
    toggle.type='button';toggle.className='btn sm sidetoggle';
    toggle.innerHTML='<i class="fa-solid fa-bars" aria-hidden="true"></i> <span data-i="sections">الأقسام</span>';
    toggle.setAttribute('aria-expanded','false');
    var nav=document.createElement('nav');nav.className='sidenav';
    var content=document.createElement('div');content.className='dashcontent';
    var links={};
    panes.forEach(function(pane){
      var wrap=document.createElement('section');
      wrap.className='dashpane';wrap.id='pane-'+pane.id;wrap.hidden=true;
      pane.nodes.forEach(function(n){wrap.appendChild(n);});
      content.appendChild(wrap);pane.wrap=wrap;
      var a=document.createElement('a');
      a.href='#'+pane.id;a.className='sidelink';a.dataset.pane=pane.id;
      if(pane.head){
        var icon=pane.head.querySelector('i');
        if(icon)a.appendChild(icon.cloneNode(true));
        var label=pane.head.querySelector('[data-i]');
        if(label){var c=label.cloneNode(true);c.removeAttribute('id');a.appendChild(c);}
        else a.appendChild(document.createTextNode(pane.head.textContent.trim()));
      }else{
        a.innerHTML='<i class="fa-solid fa-gauge-high" aria-hidden="true"></i> <span data-i="overview">نظرة عامة</span>';
      }
      nav.appendChild(a);links[pane.id]=a;
    });
    aside.appendChild(toggle);aside.appendChild(nav);
    layout.appendChild(aside);layout.appendChild(content);
    main.appendChild(layout);
    function show(id,focus){
      if(!links[id])id='overview';
      panes.forEach(function(p){
        p.wrap.hidden=p.id!==id;
        links[p.id].classList.toggle('active',p.id===id);
        if(p.id===id)links[p.id].setAttribute('aria-current','page');
        else links[p.id].removeAttribute('aria-current');
      });
      aside.classList.remove('open');
      toggle.setAttribute('aria-expanded','false');
      // Charts sized while hidden need a resize once visible.
      window.dispatchEvent(new Event('resize'));
      if(focus)content.scrollIntoView({block:'start'});
    }
    function fromHash(){show((location.hash||'').slice(1)||'overview',false);}
    window.addEventListener('hashchange',fromHash);
    toggle.addEventListener('click',function(){
      var open=aside.classList.toggle('open');
      toggle.setAttribute('aria-expanded',String(open));
    });
    // In-page anchor links to a section select its pane too.
    document.addEventListener('click',function(e){
      var a=e.target.closest&&e.target.closest('a[href^="#"]');
      if(a&&links[a.getAttribute('href').slice(1)]){
        // hashchange will fire; if same hash, show directly.
        if(location.hash===a.getAttribute('href'))show(a.getAttribute('href').slice(1),true);
      }
    });
    fromHash();
    window.kargoShowSection=show;
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
  else init();
})();
