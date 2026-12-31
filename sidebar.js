// Professional SaaS sidebar for cafe/merchant/admin dashboards.
// Groups each top-level <h2> section (and everything until the next
// <h2>) into its own pane; the sidebar shows one pane at a time.
// Content before the first <h2> (plan line, KPIs, onboarding) becomes
// the Overview pane. Hash deep-links (#catalog, #ordersec, ...) keep
// working and select the matching pane. Desktop: collapsible rail
// (persisted). Mobile: in-flow expanding nav. RTL-aware via logical
// CSS; labels reuse each page's data-i dictionary.
(function(){
  function init(){
    var main=document.querySelector('main');
    if(!main||main.dataset.sidebar)return;
    var heads=[].slice.call(main.querySelectorAll(':scope > h2, :scope > section > h2'));
    if(heads.length<2)return;
    main.dataset.sidebar='1';
    // Page-declared external links (e.g. admin-only pages) join the
    // sidebar nav. Only pages that declare one get the link, so shared
    // cafe/merchant sidebars never show admin destinations.
    var external=[].slice.call(main.querySelectorAll('[data-sidebar-link]'));
    external.forEach(function(a){a.remove();});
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
    var layout=document.createElement('div');layout.className='dashlayout';
    var aside=document.createElement('aside');aside.className='dashside';
    aside.setAttribute('aria-label','Dashboard sections');
    // Mobile bar: current section + open button (drawer below 900px).
    var toggle=document.createElement('button');
    toggle.type='button';toggle.className='sidetoggle';
    toggle.innerHTML='<i class="fa-solid fa-bars" aria-hidden="true"></i>'+
      '<span class="sidecurrent" data-i="overview">نظرة عامة</span>'+
      '<i class="fa-solid fa-chevron-down sidechev" aria-hidden="true"></i>';
    toggle.setAttribute('aria-expanded','false');
    toggle.setAttribute('aria-haspopup','true');
    var backdrop=document.createElement('div');backdrop.className='sidebackdrop';
    backdrop.hidden=true;
    var burger=document.createElement('button');
    burger.type='button';burger.className='sideburger';
    burger.innerHTML='<i class="fa-solid fa-bars" aria-hidden="true"></i>';
    burger.setAttribute('aria-label','طي / توسيع القائمة');
    var group=document.createElement('div');group.className='sidegroup';
    group.innerHTML='<span data-i="sidemenu">القائمة الرئيسية</span>';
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
      var chip=document.createElement('span');chip.className='sideicon';
      var label=document.createElement('span');label.className='sidelabel';
      if(pane.head){
        var icon=pane.head.querySelector('i');
        chip.innerHTML=icon?icon.outerHTML:'<i class="fa-solid fa-layer-group" aria-hidden="true"></i>';
        var src=pane.head.querySelector('[data-i]');
        if(src){var c=src.cloneNode(true);c.removeAttribute('id');label.appendChild(c);}
        else label.textContent=pane.head.textContent.trim();
      }else{
        chip.innerHTML='<i class="fa-solid fa-gauge-high" aria-hidden="true"></i>';
        label.innerHTML='<span data-i="overview">نظرة عامة</span>';
      }
      a.appendChild(chip);a.appendChild(label);
      a.title=label.textContent.trim();
      nav.appendChild(a);links[pane.id]=a;
    });
    external.forEach(function(src){
      var a=document.createElement('a');
      a.href=src.getAttribute('href');a.className='sidelink';
      var chip=document.createElement('span');chip.className='sideicon';
      chip.innerHTML='<i class="'+(src.dataset.sidebarIcon||'fa-solid fa-arrow-up-right-from-square')+'" aria-hidden="true"></i>';
      var label=document.createElement('span');label.className='sidelabel';
      if(src.children.length){
        [].slice.call(src.children).forEach(function(n){label.appendChild(n.cloneNode(true));});
      }else label.textContent=src.textContent.trim();
      a.appendChild(chip);a.appendChild(label);
      a.title=label.textContent.trim();
      nav.appendChild(a);
    });
    aside.appendChild(burger);
    aside.appendChild(toggle);
    aside.appendChild(group);aside.appendChild(nav);
    layout.appendChild(aside);layout.appendChild(content);
    main.appendChild(layout);document.body.appendChild(backdrop);
    try{
      if(localStorage.getItem('kargo_sidebar_collapsed')==='1')
        layout.classList.add('collapsed');
    }catch(e){}
    function syncCollapse(){
      var c=layout.classList.contains('collapsed');
      burger.setAttribute('aria-expanded',String(!c));
      var lang=document.documentElement.lang;
      burger.title=c?(lang==='en'?'Expand menu':'توسيع القائمة')
                    :(lang==='en'?'Collapse menu':'طي القائمة');
      burger.setAttribute('aria-label',burger.title);
    }
    function doCollapse(){
      var c=layout.classList.toggle('collapsed');
      try{localStorage.setItem('kargo_sidebar_collapsed',c?'1':'0');}catch(e){}
      syncCollapse();
      window.dispatchEvent(new Event('resize'));
    }
    burger.addEventListener('click',doCollapse);
    syncCollapse();
    function closeDrawer(){
      aside.classList.remove('open');backdrop.hidden=true;
      toggle.setAttribute('aria-expanded','false');
    }
    function show(id,focus){
      if(!links[id])id='overview';
      panes.forEach(function(p){
        p.wrap.hidden=p.id!==id;
        links[p.id].classList.toggle('active',p.id===id);
        if(p.id===id)links[p.id].setAttribute('aria-current','page');
        else links[p.id].removeAttribute('aria-current');
      });
      var cur=toggle.querySelector('.sidecurrent');
      var lab=links[id].querySelector('.sidelabel');
      if(cur&&lab){cur.removeAttribute('data-i');cur.textContent=lab.textContent.trim();}
      closeDrawer();
      window.dispatchEvent(new Event('resize'));
      if(focus)content.scrollIntoView({block:'start'});
    }
    function fromHash(){show((location.hash||'').slice(1)||'overview',false);}
    window.addEventListener('hashchange',fromHash);
    toggle.addEventListener('click',function(){
      var open=aside.classList.toggle('open');
      backdrop.hidden=!open;
      toggle.setAttribute('aria-expanded',String(open));
    });
    backdrop.addEventListener('click',closeDrawer);
    document.addEventListener('keydown',function(e){
      if(e.key==='Escape')closeDrawer();
    });
    document.addEventListener('click',function(e){
      var a=e.target.closest&&e.target.closest('a[href^="#"]');
      if(a&&links[a.getAttribute('href').slice(1)]){
        if(location.hash===a.getAttribute('href'))show(a.getAttribute('href').slice(1),true);
      }
    });
    var langBtn=document.getElementById('lang');
    if(langBtn)langBtn.addEventListener('click',function(){
      setTimeout(function(){syncCollapse();fromHash();},0);
    });
    fromHash();
    window.kargoShowSection=show;
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
  else init();
})();
