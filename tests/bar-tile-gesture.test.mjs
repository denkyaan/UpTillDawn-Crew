import test from 'node:test'
import assert from 'node:assert/strict'
import {barTileQuantity,moveBarTilePress,releaseBarTilePress} from '../lib/venue/bar-tile-gesture.ts'

const press={id:1,time:50,x:100,y:100,moved:false}
test('tap and long press are mutually exclusive at the exact threshold',()=>{
 assert.equal(releaseBarTilePress(press,1,474,true),'tap')
 assert.equal(releaseBarTilePress(press,1,475,true),'remove')
 assert.equal(releaseBarTilePress(press,1,2000,true),'remove')
})
test('swiping, moving away or releasing another pointer never hits a product',()=>{
 let moving=moveBarTilePress(press,1,100,111)
 moving=moveBarTilePress(moving,1,100,100)
 assert.equal(releaseBarTilePress(moving,1,500,true),'cancel')
 assert.equal(releaseBarTilePress(press,1,500,false),'cancel')
 assert.equal(releaseBarTilePress(null,1,500,true),'unrelated')
 assert.equal(releaseBarTilePress(press,2,500,true),'unrelated')
 assert.deepEqual(moveBarTilePress(press,2,100,200),press)
})
test('holding removes exactly one, never negative; tapping stays in stock',()=>{
 assert.equal(barTileQuantity(2,5,-1),1)
 assert.equal(barTileQuantity(0,5,-1),0)
 assert.equal(barTileQuantity(2,5,1),3)
 assert.equal(barTileQuantity(5,5,1),5)
 assert.equal(barTileQuantity(5,4,1),5)
})
