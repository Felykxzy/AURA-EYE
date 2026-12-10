import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const browser=await chromium.launch({args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
 const context=await browser.newContext({permissions:['camera']});
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:8080/entity-experimental.html');
 await page.waitForFunction(()=>document.querySelector('#status')?.textContent.includes('Кости пальцев: 30'),{},{timeout:90000});
 await page.click('#cam');await page.waitForFunction(()=>document.querySelector('#cam')?.textContent==='Выключить',{},{timeout:120000});
 await page.waitForTimeout(3000);assert.equal(await page.locator('#cam').textContent(),'Выключить');await page.click('#cam');assert.equal(await page.locator('#cam').textContent(),'Камера');assert.deepEqual(errors,[]);
 fs.mkdirSync('test-results',{recursive:true});fs.writeFileSync('test-results/camera.json',JSON.stringify({status:'PASS',scope:'synthetic camera lifecycle, not human recognition'}));
}finally{await browser.close();}
