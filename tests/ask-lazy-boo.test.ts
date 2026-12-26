import test from 'node:test'
import assert from 'node:assert/strict'
import {handle} from '../supabase/functions/ask-lazy-boo/index.ts'
const noteId='12345678-1234-1234-1234-123456789012'
const request=(body={},origin='http://localhost:8000')=>new Request('https://example.test',{
 method:'POST',headers:{'content-type':'application/json',origin},
 body:JSON.stringify({question:'Explain current',noteId,...body})})
const deps=()=>({
 verify:async()=>({authenticated:true,user:{id:'a'}}),
 store:()=>({consume:async()=>({allowed:true})}),
 loadNote:async()=>({notes:{summary:'Resistors',importantTimestamps:[{topic:'Current',startSeconds:42}]},meta:{durationSeconds:120,videoId:'abcdefghijk'}}),
 generate:async()=>({answer:'Flow of charge',sources:[1]}),
 transcribe:async()=>({durationReliable:true,totalDurationSeconds:5000,segments:[{text:'Current',startSeconds:4210}]})
})
test('Boo requires authentication before reading notes',async()=>assert.equal((await handle(request())).status,401))
test('Boo rejects foreign browser origins',async()=>assert.equal((await handle(request({},'https://other.invalid'),deps())).status,403))
test('Boo limits input',async()=>assert.equal((await handle(request({question:'a'.repeat(801)}),deps())).status,400))
test('Boo fails closed without persistent limits',async()=>assert.equal((await handle(request(),{...deps(),store:()=>null})).status,503))
test('Boo separates quota and uses verified identity',async()=>{
 const calls=[]
 const res=await handle(request({userId:'other'}),{...deps(),store:()=>({consume:async(...args)=>{calls.push(args);return {allowed:false}}})})
 assert.equal(res.status,429)
 assert.deepEqual(calls,[['user:a','ask-lazy-boo','minute',5]])
})
test('Boo uses only saved timestamps and no caption API by default',async()=>{
 const res=await handle(request({notes:'forged'}),{...deps(),transcribe:async()=>{throw Error()},generate:async data=>{
 assert.doesNotMatch(data,/forged/);return {answer:'Current',sources:[1,1]}
 }})
 assert.equal(res.headers.get('cache-control'),'no-store')
 assert.deepEqual((await res.json()).times,[42])
})
test('Boo rejects hallucinated source IDs',async()=>assert.equal((await handle(request(),{...deps(),generate:async()=>({answer:'x',sources:[99]})})).status,502))
test('Boo supports hour-long caption links',async()=>{
 const res=await handle(request({transcript:true}),{...deps(),generate:async()=>({answer:'x',sources:[0]})})
 assert.deepEqual((await res.json()).times,[4210])
})
test('Boo refuses a missing or inaccessible note before Gemini',async()=>{
 let sent=false
 const res=await handle(request(),{...deps(),loadNote:async()=>{throw Error()},generate:async()=>{sent=true}})
 assert.equal(sent,false);assert.equal(res.status,503)
})
test('Boo handles unsupported questions without invented evidence',async()=>{
 const res=await handle(request(),{...deps(),generate:async()=>({answer:'made up',sources:[]})})
 assert.deepEqual((await res.json()).times,[])
})
test('Boo returns sanitized structured questions for numerical, MCQ, theory and viva prompts',async()=>{
 const res=await handle(request({question:'Give me practice questions'}),{
  ...deps(),
  generate:async()=>({
   answer:'Practice set',
   sources:[1],
   questions:[
    {
     number:1,
     topic:'Circuits',
     type:'Numerical',
     question:'Find $I_L$ when $V_{TH}=10V$.',
     given:['$V_{TH} = 10\\text{ V}$','$R_{TH} = 2\\Omega$','$R_L = 3\\Omega$'],
     formulas:['I_L = \\frac{V_{TH}}{R_{TH} + R_L}'],
     hint:'Use Ohm law on the series loop.',
     solutionSteps:{
      given:'$V_{TH}=10V, R_{TH}=2\\Omega, R_L=3\\Omega$',
      formula:'I_L = \\frac{V_{TH}}{R_{TH}+R_L}',
      substitution:'$I_L = \\frac{10}{2+3}$',
      calculation:'$I_L = \\frac{10}{5} = 2$',
      finalAnswer:'$I_L = 2\\text{ A}$'
     }
    },
    {question:''}
   ]
  })
 })
 assert.equal(res.status,200)
 const body=await res.json()
 assert.equal(body.questions.length,1)
 assert.equal(body.questions[0].type,'Numerical')
 assert.equal(body.questions[0].solutionSteps.finalAnswer,'$I_L = 2\\text{ A}$')
})
test('Boo accepts structured-only response without forcing answer text',async()=>{
 const res=await handle(request({question:'Viva question'}),{
  ...deps(),
  generate:async()=>({
   answer:'',
   sources:[1],
   questions:[{topic:'Ohm Law',type:'Viva',question:'Why does resistance increase with temperature in metals?',answer:'Increased lattice vibrations scatter electrons.'}]
  })
 })
 assert.equal(res.status,200)
 const body=await res.json()
 assert.equal(body.questions.length,1)
})
test('Boo returns structured 429 metadata for user minute, user day, and global day limits without leaking global counts',async()=>{
 const resetIso='2026-12-23T00:00:00.000Z'
 const minRes=await handle(request(),{
  ...deps(),
  store:()=>({consume:async(_s,_e,w)=>w==='minute'?{allowed:false,retry_after_seconds:42,window_reset_at:resetIso}:{allowed:true,remaining:19}})
 })
 assert.equal(minRes.status,429)
 assert.equal(minRes.headers.get('retry-after'),'42')
 const minBody=await minRes.json()
 assert.equal(minBody.code,'CHAT_LIMIT_MINUTE')
 assert.equal(minBody.limitType,'user_minute')
 assert.equal(minBody.retryAfterSeconds,42)
 assert.equal(minBody.windowResetAt,resetIso)

 const dayRes=await handle(request(),{
  ...deps(),
  store:()=>({consume:async(who,_e,w)=>who.startsWith('user:')&&w==='day'?{allowed:false,retry_after_seconds:1800,window_reset_at:resetIso}:{allowed:true,remaining:4}})
 })
 assert.equal(dayRes.status,429)
 const dayBody=await dayRes.json()
 assert.equal(dayBody.code,'CHAT_LIMIT_DAY')
 assert.equal(dayBody.limitType,'user_day')
 assert.deepEqual(dayBody.quota,{remainingToday:0,dailyLimit:20})

 const globalRes=await handle(request(),{
  ...deps(),
  store:()=>({consume:async(who)=>who==='global:boo'?{allowed:false,retry_after_seconds:1800,window_reset_at:resetIso}:{allowed:true,remaining:15}})
 })
 assert.equal(globalRes.status,429)
 const globalBody=await globalRes.json()
 assert.equal(globalBody.code,'GLOBAL_CHAT_LIMIT')
 assert.equal(globalBody.limitType,'global_day')
 assert.equal(globalBody.quota,undefined)
})
test('Boo does not charge daily or global quota on invalid input, unavailable notes, or missing transcript',async()=>{
 const calls:string[]=[]
 const trackStore=()=>({consume:async(who:string,_e:string,w:string)=>{calls.push(`${who}:${w}`);return {allowed:true,remaining:19}}})

 const badInput=await handle(request({question:''}),{...deps(),store:trackStore})
 assert.equal(badInput.status,400)
 assert.deepEqual(calls,[])

 const noNote=await handle(request(),{...deps(),store:trackStore,loadNote:async()=>{throw Error('missing')}})
 assert.equal(noNote.status,503)
 assert.deepEqual(calls,['user:a:minute'])

 calls.length=0
 const noTranscript=await handle(request({transcript:true}),{...deps(),store:trackStore,transcribe:async()=>{throw Error('none')}})
 assert.equal(noTranscript.status,422)
 assert.deepEqual(calls,['user:a:minute'])
})
test('Boo includes accurate user remainingToday quota on 200 responses',async()=>{
 const res=await handle(request(),{
  ...deps(),
  store:()=>({consume:async(_s,_e,w)=>({allowed:true,remaining:w==='day'?14:4})})
 })
 assert.equal(res.status,200)
 const body=await res.json()
 assert.deepEqual(body.quota,{remainingToday:14,dailyLimit:20})
})
test('generate-page.js keeps chapter Copy button outside summary element for accessibility',async()=>{
 const fs=await import('node:fs')
 const path=await import('node:path')
 const src=fs.readFileSync(path.join(process.cwd(),'js','pages','generate-page.js'),'utf8')
 assert.ok(src.includes('summary.append(numBadge, titleSpan);'))
 assert.ok(src.includes('details.appendChild(chapterCopyBtn);'))
 assert.ok(!src.includes('summary.append(numBadge, titleSpan, chapterCopyBtn);'))
})
test('Boo forwards bounded sanitized history (max 3 turns) and preserves difficulty field',async()=>{
 let captured=''
 const res=await handle(request({
  question:'Explain step 2',
  history:[
   {question:'q1',answer:'a1'},
   {question:'q2',answer:'a2'},
   {question:'q3',answer:'a3'},
   {question:'q4',answer:'a4'}
  ]
 }),{
  ...deps(),
  generate:async data=>{
   captured=data
   return {
    answer:'Step 2 uses Kirchhoff law.',
    sources:[1],
    questions:[{topic:'Circuits',type:'Numerical',difficulty:'Medium',question:'Compute $I_L$'}]
   }
  }
 })
 assert.equal(res.status,200)
 const sent=JSON.parse(captured)
 assert.equal(sent.history.length,3)
 assert.equal(sent.history[0].question,'q2')
 const body=await res.json()
 assert.equal(body.questions[0].difficulty,'Medium')
})
test('Boo distinguishes Gemini provider failure (502) from user rate limit (429)',async()=>{
 const res=await handle(request(),{
  ...deps(),
  generate:async()=>{throw new Error('upstream 502')}
 })
 assert.equal(res.status,503)
 const body=await res.json()
 assert.equal(body.limitType,undefined)
})
test('Boo frontend keeps zero innerHTML and zero persistent web storage',async()=>{
 const fs=await import('node:fs')
 const path=await import('node:path')
 const src=fs.readFileSync(path.join(process.cwd(),'js','shared','ask-lazy-boo.js'),'utf8')
 const codeOnly=src.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/.*$/gm,'')
 assert.ok(!/\.(innerHTML|outerHTML)\b|document\.write\b|localStorage\b|sessionStorage\b|indexedDB\b/.test(codeOnly))
})
