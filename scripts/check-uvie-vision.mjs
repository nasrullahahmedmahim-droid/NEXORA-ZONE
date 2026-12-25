import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const images = await Promise.all(['tests/fixtures/study-vision/printed.png','tests/fixtures/study-vision/handwritten.jpg'].map(async (f,i) =>
  'data:image/' + (i ? 'jpeg' : 'png') + ';base64,' + (await readFile(f)).toString('base64')));
let received = false;
const upstream = createServer(async (req,res) => {
  if (req.url.endsWith('/models')) {
    res.setHeader('Content-Type','application/json');
    return res.end(JSON.stringify({data:[{id:'test-vision',architecture:{input_modalities:['text','image']}}]}));
  }
  let body=''; for await (const chunk of req) body += chunk;
  const payload=JSON.parse(body);
  const urls=payload.messages.flatMap(m=>Array.isArray(m.content) ? m.content.filter(p=>p.type==='image_url').map(p=>p.image_url.url) : []);
  assert.deepEqual(urls,images);
  received=true;
  res.writeHead(200,{'Content-Type':'text/event-stream'});
  res.end('data: '+JSON.stringify({choices:[{delta:{content:'Both images received.'},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n');
});
await new Promise(r=>upstream.listen(0,'127.0.0.1',r));
const socket=createServer(); await new Promise(r=>socket.listen(0,'127.0.0.1',r));
const port=socket.address().port; await new Promise(r=>socket.close(r));
const app=spawn(process.execPath,['--import','tsx','server.ts'],{env:{...process.env,NODE_ENV:'test',PORT:String(port),
 OPENROUTER_API_KEY:'test',OPENROUTER_BASE_URL:'http://127.0.0.1:'+upstream.address().port,
 OPENROUTER_MODEL:'test-vision',OPENROUTER_VISION_MODELS:'test-vision',OPENROUTER_VISION_MODEL:'test-vision',
 OPENAI_API_KEY:'',GEMINI_ENABLED:'false',GROQ_API_KEY:'',NVIE_OLLAMA_MODEL:''},stdio:'ignore'});
try {
 let ready=false; for(let i=0;i<80;i++){try{if((await fetch('http://127.0.0.1:'+port+'/api/health')).ok){ready=true;break}}catch{} await new Promise(r=>setTimeout(r,250))}
 assert.ok(ready);
 const response=await fetch('http://127.0.0.1:'+port+'/api/or/chat',{method:'POST',headers:{'Content-Type':'application/json'},
 body:JSON.stringify({messages:[{role:'user',content:[{type:'text',text:'Compare these images'},...images.map(url=>({type:'image_url',image_url:{url}}))]}]})});
 const body=await response.text();
 assert.equal(response.status,200); assert.ok(received); assert.match(body,/Both images received/); assert.match(body,/\[DONE\]/);
 console.log('UVIE multi-image vision-provider transmission and SSE PASS (mock provider)');
} finally {app.kill(); upstream.close()}
