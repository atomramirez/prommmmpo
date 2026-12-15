const fs=require('fs'), vm=require('vm'),assert=require('assert')
const html=fs.readFileSync('outputs/Portfolio-Form.html','utf8')
const txt=fs.readFileSync('outputs/Portfolio-Prompt.txt','utf8')
const sections=Array.from(html.matchAll(/<section data-title="([^"]+)">([\s\S]*?)<\/section>/g),([,title,s])=>{
 const fields=Array.from(s.matchAll(/data-label="([^"]+)"/g),([,label])=>({dataset:{label},value:''}))
 return {dataset:{title},querySelectorAll:()=>fields}
})
assert.equal(sections.length,5)
assert.equal(sections.flatMap(s=>s.querySelectorAll()).length,txt.slice(txt.indexOf('ส่วนที่ 1')).match(/\[ \]/g).length)
const elements={}, target={addEventListener(){},getElementById:id=>elements[id]??={},querySelectorAll:()=>sections}
let copied
vm.runInNewContext(html.split('<script>')[1].split('</script>')[0],{document:target,window:target,navigator:{clipboard:{writeText(v){copied=v}}}})
sections[0].querySelectorAll()[0].value='ชื่อ ทดสอบ'
sections[3].querySelectorAll()[1].value='https://example.com/test'
elements.copy.onclick().then(()=>{
assert(copied.includes('ชื่อ ทดสอบ')&&copied.includes('https://example.com/test')&&!copied.includes('ช่องทางอื่น —'))
assert(copied.endsWith(txt.slice(txt.indexOf('คำสั่งออกแบบสำหรับ Canva AI')).replaceAll('\r','')))
console.log('Verified form layout data, generated prompt, empty fields and copy handler.')
})

