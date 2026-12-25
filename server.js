const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');
const root = process.env.STATIC_DIR || __dirname;
const rooms = new Map();
const mime = { '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8', '.js':'application/javascript; charset=utf-8', '.json':'application/json; charset=utf-8', '.svg':'image/svg+xml' };
const games = { tap:15, color:20, vote:20, memory:30 };
const questions = [
  { prompt:'Что бы ты выбрал на целый год?', choices:['Бесплатные путешествия','Бесплатную еду','Бесконечный отпуск','Неограниченный интернет'] },
  { prompt:'Какой суперсилой было бы веселее обладать?', choices:['Телепортация','Чтение мыслей','Невидимость','Остановка времени'] },
  { prompt:'Что лучше всего спасает скучную вечеринку?', choices:['Танцевальный баттл','Пицца','Караоке','Настолка'] },
  { prompt:'Куда бы ты телепортировался прямо сейчас?', choices:['На море','В Токио','Домой в кровать','На концерт'] }
];
const code = () => { const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s=''; for(let i=0;i<4;i++)s+=alphabet[Math.floor(Math.random()*alphabet.length)]; return s; };
const send = (res, status, data) => { res.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Access-Control-Allow-Origin':'*'}); res.end(JSON.stringify(data)); };
async function body(req){let raw='';for await(const chunk of req)raw+=chunk;if(!raw)return {};try{return JSON.parse(raw)}catch{return {};}}
function publicRoom(r){return {id:r.id,joinUrl:r.joinUrl,phase:r.phase,game:r.game,players:r.players,target:r.target,sequence:r.sequence,progress:r.progress,completed:r.completed,votes:r.votes,question:r.question,deadline:r.deadline,round:r.round};}
function lanAddress(){for(const entries of Object.values(os.networkInterfaces()))for(const item of entries||[])if(item.family==='IPv4'&&!item.internal)return item.address;return 'localhost';}
function room(req,res,id){const r=rooms.get(id.toUpperCase());if(!r)return send(res,404,{error:'Комната не найдена'});return r;}
function fail(res,msg,status=400){send(res,status,{error:msg});}
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost'); const parts=url.pathname.split('/').filter(Boolean);
  if(req.method==='OPTIONS'){res.writeHead(204,{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Headers':'Content-Type'});return res.end();}
  if(parts[0]==='api'){
    if(req.method==='POST'&&parts[1]==='rooms'&&parts.length===2){let id;do{id=code()}while(rooms.has(id));const r={id,joinUrl:`http://${lanAddress()}:${Number(process.env.PORT||3000)}/?controller=${id}`,phase:'lobby',game:null,players:[],target:0,sequence:[],progress:{},completed:[],votes:{},question:null,deadline:0,round:0,lastInput:{}};rooms.set(id,r);return send(res,201,publicRoom(r));}
    if(parts[1]!=='rooms'||!parts[2])return fail(res,'Неизвестный адрес',404);
    const r=room(req,res,parts[2]);if(!r)return;
    if(req.method==='GET'&&parts.length===3)return send(res,200,publicRoom(r));
    if(req.method!=='POST')return fail(res,'Метод не поддерживается',405);
    const data=await body(req);const action=parts[3];
    if(action==='join'){
      if(!data.id||!data.name)return fail(res,'Нужно указать имя');let p=r.players.find(x=>x.id===String(data.id));if(!p){if(r.players.length>=8)return fail(res,'В комнате уже 8 игроков');p={id:String(data.id).slice(0,80),name:String(data.name).trim().slice(0,16)||'Игрок',score:0};r.players.push(p);}else p.name=String(data.name).trim().slice(0,16)||p.name;return send(res,200,publicRoom(r));
    }
    if(action==='choose'){
      if(r.phase!=='lobby')return fail(res,'Раунд уже идёт');if(!games[data.game])return fail(res,'Нет такой игры');r.game=data.game;return send(res,200,publicRoom(r));
    }
    if(action==='start'){
      if(r.phase!=='lobby')return fail(res,'Сначала завершите текущий раунд');if(!r.game)return fail(res,'Выбери мини-игру');if(!r.players.length)return fail(res,'Подключи хотя бы одного игрока');r.phase='playing';r.round++;r.deadline=Date.now()+games[r.game]*1000;r.target=Math.floor(Math.random()*4);r.votes={};r.progress={};r.completed=[];r.lastInput={};r.sequence=Array.from({length:5},()=>Math.floor(Math.random()*4));r.question=questions[Math.floor(Math.random()*questions.length)];return send(res,200,publicRoom(r));
    }
    if(action==='again'){if(r.phase!=='results')return fail(res,'Раунд ещё не завершён');r.phase='lobby';r.game=null;r.deadline=0;r.votes={};return send(res,200,publicRoom(r));}
    if(action==='target'){
      if(r.phase==='playing'&&r.game==='color'){let n=Number(data.value);if(Number.isInteger(n)&&n>=0&&n<4)r.target=n;}return send(res,200,publicRoom(r));
    }
    if(action==='finish'){
      if(r.phase==='playing'){
        if(r.game==='vote'){const count={};for(const v of Object.values(r.votes))count[v]=(count[v]||0)+1;const max=Math.max(0,...Object.values(count));if(max>0)for(const p of r.players)if(count[r.votes[p.id]]===max)p.score+=Object.values(count).filter(n=>n===max).length>1?1:2;}
        r.phase='results';r.deadline=0;
      }return send(res,200,publicRoom(r));
    }
    if(action==='input'){
      if(r.phase!=='playing')return fail(res,'Раунд не идёт');const p=r.players.find(x=>x.id===String(data.id));if(!p)return fail(res,'Игрок не подключён',403);const now=Date.now();const previous=r.lastInput[p.id]||0;if(now-previous<80)return send(res,200,{ok:true});r.lastInput[p.id]=now;
      if(r.game==='tap'&&data.kind==='tap')p.score++;
      else if(r.game==='color'&&data.kind==='color'){const n=Number(data.value);if(n===r.target)p.score++;}
      else if(r.game==='vote'&&data.kind==='vote'){const n=Number(data.value);if(Number.isInteger(n)&&n>=0&&n<4)r.votes[p.id]=n;}
      else if(r.game==='memory'&&data.kind==='memory'&&!r.completed.includes(p.id)){
        const n=Number(data.value),progress=r.progress[p.id]||0;
        if(n===r.sequence[progress]){r.progress[p.id]=progress+1;if(r.progress[p.id]===r.sequence.length){p.score+=3;r.completed.push(p.id);}}
        else r.progress[p.id]=n===r.sequence[0]?1:0;
      }
      return send(res,200,{ok:true});
    }
    return fail(res,'Неизвестное действие',404);
  }
  if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405);return res.end('Method not allowed');}
  let requested=decodeURIComponent(url.pathname);if(requested==='/'||requested.endsWith('/'))requested+="index.html";const file=path.resolve(root,'.'+requested);if(!file.startsWith(root+path.sep)&&file!==root){res.writeHead(403);return res.end('Forbidden');}
  fs.readFile(file,(err,content)=>{if(err){res.writeHead(404,{'Content-Type':'text/plain'});return res.end('Not found');}res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(req.method==='HEAD'?undefined:content);});
});
const port=Number(process.env.PORT||3000);server.listen(port,'0.0.0.0',()=>console.log(`ШУМ запущен: http://localhost:${port}`));
