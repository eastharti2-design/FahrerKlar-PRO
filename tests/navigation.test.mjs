import {test} from 'node:test'
import assert from 'node:assert/strict'
import {address,mapsLink,gpx} from '../platform/navigation.mjs'
test('Only destination fields leave the tour',()=>{
  const a=address({street:'A & B 4',city:'Köln',postal_code:'50667',customer_name:'Private',notes:'Private'})
  assert.equal(a,'A & B 4, 50667 Köln')
  assert.equal(address({city:'Bonn'}),'')
  assert.equal(new URL(mapsLink('apple',[a])).searchParams.get('daddr'),a)
  const params=new URL(mapsLink('google',[a,'B','C'])).searchParams
  assert.equal(params.get('waypoints'),a+'|B')
  assert.equal(params.get('destination'),'C')
})
test('Never truncate a route silently',()=>{
  for(const [mode,points] of [['google',['A','B','C','D','E']],['apple',['A','B']],['google',['A|B']],['google',['']],['google',['x'.repeat(2050)]],['unknown',['A']]])
    assert.equal(mapsLink(mode,points),null)
})
test('Validate GPX decimal degrees and preserve order',()=>{
  assert.match(gpx([['50,12','-1'],['-90',180]]),/lat="50.12" lon="-1".*lat="-90" lon="180"/)
  for(const row of [['',1],[91,2],[0,-181],['<x>',0]])assert.throws(()=>gpx([row]))
})