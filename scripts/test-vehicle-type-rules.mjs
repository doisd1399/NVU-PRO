// Tipo do veículo (Truck, Carreta, Ônibus) num cadastro ANTIGO, sem o campo: a gestão da empresa grava pelas regras atuais (nenhuma
// regra nova é necessária), o resto do cadastro fica igual e quem não é da gestão não altera. Só emulador.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import {initializeTestEnvironment,assertFails,assertSucceeds} from '@firebase/rules-unit-testing';
import {doc,updateDoc} from 'firebase/firestore';
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8085');
const projectId='demo-nvu-v36-4-staging';
const require=createRequire(new URL('../functions/package.json',import.meta.url)),admin=require(path.resolve('functions/lib/firebaseAdmin.js'));
admin.initializeApp({projectId});const db=admin.firestore();
const {refreshCompanyAccess}=require('../functions/lib/companyAccess');
const env=await initializeTestEnvironment({projectId,firestore:{rules:await fs.readFile('firestore.rules','utf8')}});
const companyId='tipo-dc',old={companyId,name:'Scania 113',paintCode:'Azul',status:'available',sequenceId:'pasta-1'};
try {
 await env.clearFirestore();
 await db.doc(`frotas/${companyId}`).set({companyName:'DC',ownerId:'dono',userId:'dono',status:'active',simulatorId:'gto'});
 for(const [uid,roles,target] of [['dono',['owner','admin'],companyId],['gestor',['admin'],companyId],['motorista',['driver'],companyId],['outra',['admin'],'tipo-outra']]){
  await db.doc(`users/${uid}`).set({name:uid,status:'active',role:roles.includes('admin')?'admin':'driver'});
  await db.doc(`companyMembers/${uid}_${target}`).set({userId:uid,companyId:target,roles,status:'active'});await refreshCompanyAccess(db,uid,target);
 }
 const save=(uid,vehicleCategory)=>updateDoc(doc(env.authenticatedContext(uid).firestore(),'veiculos/v1'),{vehicleCategory});
 for(const [uid,type] of [['dono','truck'],['gestor','carreta'],['gestor','bus']]){
  await db.doc('veiculos/v1').set(old);
  await assertSucceeds(save(uid,type));
  assert.deepEqual((await db.doc('veiculos/v1').get()).data(),{...old,vehicleCategory:type});
  console.log(`PASS ${uid} grava ${type} no cadastro antigo sem mudar o resto`);
 }
 for(const uid of ['motorista','outra']){await assertFails(save(uid,'truck'));console.log(`PASS recusado para ${uid}`);}
 console.log('VEHICLE_TYPE_RULES_PASS');
} finally {await env.cleanup();await Promise.all(admin.apps.map(app=>app.delete()));}
