/* One timer shared by the graph and timesheet status strips. */
(function(){
'use strict';
let active=null,timer;
function clear(){
 if(!active)return;
 active.firstElementChild.textContent='';
 delete active.dataset.message;
 active=null;
}
window.LesnoyNotice={show(message,ms=4500){
 const section=document.getElementById('ts-panel');
 const target=document.getElementById(section&&!section.hidden?'month-notice':'week-notice');
 if(!target)return;
 clearTimeout(timer);
 clear();
 active=target;
 target.dataset.message='';
 target.firstElementChild.textContent=String(message);
 timer=setTimeout(clear,ms);
}};
})();
