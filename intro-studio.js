/* Générique du studio, au lancement d'une appli installée (2,2 s, sans son).
   À mettre tout au début du <body> : <script src="intro-studio.js"></script>, avec intro-studio.mp4 à côté.
   Il ne passe qu'une fois par lancement, jamais sur le site ouvert dans un navigateur.
   On peut le passer d'un appui. S'il tarde ou échoue, l'appli s'ouvre sans lui. */
(function(){
  var D=document,S=window.sessionStorage,app=/^android-app:/.test(D.referrer)||matchMedia('(display-mode:standalone)').matches||matchMedia('(display-mode:fullscreen)').matches||navigator.standalone===true;
  try{if(!app||S.getItem('intro-studio')||matchMedia('(prefers-reduced-motion:reduce)').matches)return;S.setItem('intro-studio','1');}catch(e){return;}
  var b=D.createElement('div'),v=D.createElement('video'),src=(D.currentScript.src||'').replace(/\.js(\?.*)?$/,'.mp4'),fini=false,url,meta=D.querySelector('meta[name=theme-color]'),teinte=meta&&meta.content;
  b.setAttribute('aria-hidden','true');b.style.cssText='position:fixed;inset:0;z-index:2147483647;background:#000;transition:opacity .3s;touch-action:none';
  v.style.cssText='width:100%;height:100%;object-fit:'+(innerWidth/innerHeight>.62?'contain':'cover');v.muted=true;v.playsInline=true;v.setAttribute('playsinline','');v.setAttribute('muted','');v.disablePictureInPicture=true;
  b.appendChild(v);D.body.insertBefore(b,D.body.firstChild);
  // barre d'état noire pendant le générique, puis la couleur voulue par l'appli
  var guet=meta&&window.MutationObserver&&new MutationObserver(function(){if(meta.content!=='#000000'){teinte=meta.content;meta.content='#000000';}});
  if(meta){meta.content='#000000';if(guet)guet.observe(meta,{attributes:true});}
  function fin(){if(fini)return;fini=true;clearTimeout(garde);if(guet){guet.takeRecords();guet.disconnect();}if(meta)meta.content=teinte;b.style.opacity='0';b.style.pointerEvents='none';setTimeout(function(){b.remove();if(url)URL.revokeObjectURL(url);},320);}
  var garde=setTimeout(fin,1800);                       // rien ne joue après 1,8 s : on ouvre l'appli
  b.addEventListener('click',fin);v.addEventListener('ended',fin);v.addEventListener('error',fin);
  v.addEventListener('playing',function(){clearTimeout(garde);garde=setTimeout(fin,3500);});
  fetch(src).then(function(r){if(!r.ok)throw 0;return r.blob();}).then(function(x){if(fini)return;url=URL.createObjectURL(x);v.src=url;
    // laisse l'écran de lancement d'Android s'effacer avant de commencer
    setTimeout(function(){if(!fini)v.play().catch(fin);},/^android-app:/.test(D.referrer)?300:0);}).catch(fin);
})();
