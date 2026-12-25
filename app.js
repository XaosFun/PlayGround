const cards=[
 {id:'self',cat:'АГЕНТ',name:'Я',class:'',d:'M38 82 C23 70 18 38 31 20 C39 8 57 8 65 21 C78 38 74 68 58 82 M24 82 C31 90 63 90 72 82 M38 42 C43 35 53 35 58 42 M44 59 C48 63 52 63 56 59 M34 29 Q48 20 63 30'},
 {id:'group',cat:'АГЕНТ',name:'Группа',class:'dark',d:'M20 78 C20 48 31 30 47 30 C63 30 74 48 74 78 M47 30 L47 18 M12 82 Q47 100 82 82 M34 49 Q47 43 60 49'},
 {id:'stranger',cat:'АГЕНТ',name:'Тень',class:'wine',d:'M34 35 L48 20 L62 35 L62 72 L48 88 L34 72 Z M48 20 L48 88 M38 57 L58 57'},
 {id:'action',cat:'ДЕЙСТВИЕ',name:'Вызов',class:'',d:'M18 70 C38 74 52 62 58 46 C64 30 76 25 88 32 M88 32 L73 22 M88 32 L76 44 M29 84 C25 71 29 58 38 49'},
 {id:'move',cat:'ДЕЙСТВИЕ',name:'Путь',class:'dark',d:'M18 82 C34 70 25 51 43 43 C58 36 54 24 75 18 M75 18 L62 15 M75 18 L69 30 M18 82 L32 78'},
 {id:'state',cat:'СОСТОЯНИЕ',name:'Покой',class:'',d:'M47 14 C26 28 17 48 30 68 C43 88 70 82 78 61 C86 40 67 22 47 14 M47 14 C48 36 48 54 47 78'},
 {id:'fear',cat:'СОСТОЯНИЕ',name:'Грань',class:'wine',d:'M18 74 L38 22 L48 47 L58 22 L78 74 M18 74 C38 84 58 84 78 74 M48 47 L48 74'},
 {id:'info',cat:'РЕСУРС',name:'Знание',class:'',d:'M24 22 C42 13 61 20 72 34 C64 50 63 69 48 82 C33 69 30 50 24 22 M24 22 C38 35 58 39 72 34 M48 82 C48 60 48 42 48 24'},
 {id:'time',cat:'РЕСУРС',name:'Время',class:'dark',d:'M48 14 C70 14 82 33 82 52 C82 74 66 86 48 86 C26 86 14 68 14 48 C14 30 28 14 48 14 M48 14 L48 52 L68 64'},
 {id:'cause',cat:'УСЛОВИЕ',name:'Причина',class:'',d:'M20 70 C36 66 36 44 52 40 C68 36 69 22 82 18 M82 18 L68 16 M82 18 L70 28 M20 70 L32 62'},
 {id:'choice',cat:'УСЛОВИЕ',name:'Выбор',class:'wine',d:'M48 84 C48 62 48 46 48 28 M48 28 L24 14 M48 28 L72 14 M24 14 C34 24 38 31 48 28 M72 14 C62 24 58 31 48 28'},
 {id:'limit',cat:'УСЛОВИЕ',name:'Граница',class:'dark',d:'M26 18 L26 82 M70 18 L70 82 M26 18 C42 28 54 28 70 18 M26 82 C42 72 54 72 70 82'}
];
let spread=[], history=[], selected=null, mirrored=false, rotated=false;
const hand=document.querySelector('#hand'), cardsEl=document.querySelector('#cards');
function svg(card){return `<svg class="rune" viewBox="0 0 96 100" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="${card.d}"/></svg>`}
function cardHTML(c,drop=false){return `<button class="card ${c.class||''} ${drop?'drop':''}" data-id="${c.id}" aria-label="${c.name}"><span class="category">${c.cat}</span>${svg(c)}<span class="name">${c.name}</span></button>`}
function renderHand(){hand.innerHTML=cards.slice(-4).map(c=>cardHTML(c)).join('');hand.querySelectorAll('.card').forEach(el=>el.onclick=()=>selectCard(el.dataset.id))}
function selectCard(id){selected=cards.find(c=>c.id===id);hand.querySelectorAll('.card').forEach(el=>el.classList.toggle('selected',el.dataset.id===id));toast(selected.name+' готова к размещению')}
function place(card){history.push([...spread]);spread.push({...card,mirrored,rotated});mirrored=false;rotated=false;renderSpread();toast(card.name+' размещена')}
function renderSpread(){cardsEl.innerHTML=spread.length?spread.map(c=>cardHTML(c,true)).join(''):'<div style="color:#aaa58f;font-family:Cormorant Garamond;font-size:18px">Выберите знак из колоды</div>';cardsEl.querySelectorAll('.card').forEach(el=>{const c=spread.find(x=>x.id===el.dataset.id);if(c?.mirrored)el.classList.add('mirrored');if(c?.rotated)el.classList.add('rotated');el.onclick=()=>{el.classList.toggle('selected')}});updateReadout()}
function updateReadout(){const n=spread.length;document.querySelector('#depth').innerHTML=[0,1,2].map(i=>`<i class="${i<n/2?'on':''}"></i>`).join('');if(!n){document.querySelector('#reading').textContent='Я ожидаю первый знак…';return}const names=spread.map(c=>c.name);document.querySelector('#reading').textContent=names.length===1?'Я узнаю границу «'+names[0]+'»':'Я '+names.map(x=>x.toLower())};
function toast(t){const x=document.querySelector('#toast');x.textContent=t;x.classList.add('show');clearTimeout(window._toast);window._toast=setTimeout(()=>x.classList.remove('show'),1400)}
function reset(){spread=[];history=[];selected=null;mirrored=false;rotated=false;renderSpread();renderHand();toast('Новый расклад')}
renderHand();renderSpread();
hand.addEventListener('click',e=>{const el=e.target.closest('.card');if(!el)return});
cardsEl.parentElement.addEventListener('click',e=>{if(!selected||e.target.closest('.card'))return;place(selected)});
document.querySelector('#board').addEventListener('click',()=>{if(selected)place(selected)});
document.querySelector('#undoBtn').onclick=()=>{if(history.length){spread=history.pop();renderSpread();toast('Последний знак отменён')}else toast('Отменять нечего')};
document.querySelector('#mirrorBtn').onclick=()=>{mirrored=!mirrored;toast(mirrored?'Инверсия включена':'Инверсия снята')};
document.querySelector('#rotateBtn').onclick=()=>{rotated=!rotated;toast(rotated?'Смысл повернут':'Обычная ориентация')};
document.querySelector('#resetBtn').onclick=reset;
document.querySelector('#soundBtn').onclick=()=>toast('Тишина колоды включена');
