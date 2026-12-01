import {FORM_REDIRECT_COUNTDOWN_SECONDS} from '../../../components/formPreviewShared';

export interface MerlinFormRuntimeOptions {
  apiUri: string;
  previewToken?: string;
}

/**
 * Browser script that posts `form[data-merlin-form]` to the public forms API.
 * Registered in the capture phase so handlers shipped in the imported HTML do not run for that form.
 */
export function merlinFormRuntimeScript({apiUri, previewToken}: MerlinFormRuntimeOptions): string {
  const api = JSON.stringify(apiUri.replace(/\/$/, ''));
  const preview = JSON.stringify(previewToken ?? '');
  const redirectDelay = FORM_REDIRECT_COUNTDOWN_SECONDS * 1000;
  return `(function(API,PREVIEW,REDIRECT_DELAY){
function emailControl(form){
  return form.querySelector('[data-merlin-field="email"]')||form.querySelector('[name="email"]');
}
function ignored(el){
  return el.hasAttribute('data-merlin-ignore');
}
function prefill(form){
  var email=emailControl(form);
  if(email&&!email.value)email.value='teste+preview@exemplo.com';
  var seen={};
  var fields=form.querySelectorAll('input,select,textarea');
  for(var i=0;i<fields.length;i++){
    var el=fields[i];
    if(el===email||el.name==='hp'||ignored(el)||el.type==='submit'||el.type==='button'||el.type==='hidden')continue;
    if(el.type==='checkbox'){el.checked=true;continue;}
    if(el.type==='radio'){
      if(!seen[el.name]){el.checked=true;seen[el.name]=true;}
      continue;
    }
    if(el.tagName==='SELECT'){
      var options=el.options;
      for(var j=0;j<options.length;j++){
        if(options[j].value){el.value=options[j].value;break;}
      }
      continue;
    }
    if(el.value)continue;
    if(el.type==='number')el.value='1';
    else if(el.type==='tel')el.value='11999999999';
    else if(el.type==='url')el.value='https://exemplo.com';
    else if(el.type==='date')el.value='2026-01-15';
    else el.value='Teste';
  }
}
function hideEl(el){
  el.hidden=true;
  el.setAttribute('hidden','');
}
function isFeedback(el){
  return el.hasAttribute('data-merlin-success')||el.hasAttribute('data-merlin-error');
}
function containsFeedback(el){
  return isFeedback(el)||!!el.querySelector('[data-merlin-success],[data-merlin-error]');
}
function hideFields(form){
  var children=form.children;
  for(var i=0;i<children.length;i++){
    var child=children[i];
    if(!containsFeedback(child)){
      hideEl(child);
      continue;
    }
    if(isFeedback(child))continue;
    var controls=child.querySelectorAll('input,select,textarea,button');
    for(var j=0;j<controls.length;j++){
      if(controls[j].closest('[data-merlin-success],[data-merlin-error]'))continue;
      hideEl(controls[j]);
    }
  }
}
function show(form,name,text){
  var el=form.querySelector('[data-merlin-'+name+']');
  if(!el)return;
  if(text)el.textContent=text;
  el.hidden=false;
  el.removeAttribute('hidden');
  el.style.display='block';
}
function payload(form){
  var emailEl=emailControl(form);
  var data={};
  var fields=form.querySelectorAll('input[name],select[name],textarea[name]');
  for(var i=0;i<fields.length;i++){
    var el=fields[i];
    var name=el.getAttribute('name');
    if(!name||name==='hp'||el===emailEl||ignored(el)||el.type==='submit'||el.type==='button'||el.type==='file')continue;
    if(el.type==='checkbox'){data[name]=el.checked;continue;}
    if(el.type==='radio'){if(el.checked)data[name]=el.value;continue;}
    data[name]=el.value;
  }
  var hp=form.querySelector('[name="hp"]');
  return {email:emailEl?String(emailEl.value||'').trim():'',data:data,hp:hp?String(hp.value||''):''};
}
function onSubmit(event){
  var form=event.target;
  if(!form||!form.getAttribute||!form.getAttribute('data-merlin-form'))return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if(form.getAttribute('data-merlin-pending')==='true')return;
  form.setAttribute('data-merlin-pending','true');
  var button=form.querySelector('[type="submit"]');
  if(button)button.disabled=true;
  var errorEl=form.querySelector('[data-merlin-error]');
  if(errorEl)errorEl.hidden=true;
  var headers={'Content-Type':'application/json'};
  if(PREVIEW)headers['X-Merlin-Preview']=PREVIEW;
  var body=payload(form);
  var redirecting=false;
  fetch(API+'/forms/public/'+encodeURIComponent(form.getAttribute('data-merlin-form'))+'/submit',{
    method:'POST',headers:headers,body:JSON.stringify(body)
  }).then(function(response){
    return response.json().catch(function(){return {};}).then(function(json){
      return {ok:response.ok,json:json};
    });
  }).then(function(result){
    if(!result.ok){
      var message=result.json&&result.json.error&&result.json.error.message||'Não foi possível enviar o formulário.';
      show(form,'error',message);
      return;
    }
    var url=result.json&&result.json.redirectUrl;
    if(url&&!form.querySelector('[data-merlin-success]')){
      window.location.href=url;
      return;
    }
    hideFields(form);
    show(form,'success');
    if(url){
      redirecting=true;
      window.setTimeout(function(){window.location.href=url;},REDIRECT_DELAY);
    }
  }).catch(function(){
    show(form,'error','Não foi possível enviar o formulário.');
  }).then(function(){
    if(redirecting)return;
    form.removeAttribute('data-merlin-pending');
    if(button)button.disabled=false;
  });
}
function ensureHoneypot(form){
  if(form.querySelector('[name="hp"]'))return;
  var input=document.createElement('input');
  input.setAttribute('name','hp');
  input.setAttribute('tabindex','-1');
  input.setAttribute('autocomplete','off');
  input.setAttribute('aria-hidden','true');
  input.style.position='absolute';
  input.style.left='-9999px';
  input.style.width='1px';
  input.style.height='1px';
  input.style.opacity='0';
  form.appendChild(input);
}
function boot(){
  var forms=document.querySelectorAll('form[data-merlin-form]');
  for(var i=0;i<forms.length;i++){
    ensureHoneypot(forms[i]);
    if(PREVIEW)prefill(forms[i]);
  }
  if(window.__merlinFormRuntime){
    document.removeEventListener('submit',window.__merlinFormRuntime,true);
  }
  window.__merlinFormRuntime=onSubmit;
  document.addEventListener('submit',onSubmit,true);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot);
else boot();
})(${api},${preview},${redirectDelay});`;
}
