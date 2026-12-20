import {z} from 'zod'
import {inventoryFormText,inventoryFormValue} from '../crew/inventory-form-fields.ts'
import {salesEuroToCents} from '../sales/euro-amount.ts'
import {assetMaintenanceTimestamp} from './asset-maintenance-clock.ts'
import {PlatformOperationFailure} from './platform-operation-receipts.ts'

const itemId=z.string().uuid()

/** Parse the complete editable asset form before starting the audited stock write. */
export function inventoryAssetFormFields(form:FormData){
 try{
  const item=itemId.parse(inventoryFormValue(form,'item_id'))
  const threshold=inventoryFormValue(form,'reorder_threshold')?.trim()||'0'
  const reorder=Number(threshold)
  if(!/^\d+$/.test(threshold)||!Number.isSafeInteger(reorder)||reorder>100000)
   throw new Error('Invalid stock threshold')
  const unit=inventoryFormValue(form,'unit_cost')?.trim()
  return {
   p_item:item,
   p_asset_code:inventoryFormText(form,'asset_code',120),
   p_barcode:inventoryFormText(form,'barcode',200),
   p_serial_number:inventoryFormText(form,'serial_number',200),
   p_location_label:inventoryFormText(form,'location_label',300),
   p_maintenance_due_at:assetMaintenanceTimestamp(inventoryFormValue(form,'maintenance_due_at'),inventoryFormValue(form,'maintenance_occurrence')),
   p_reorder_threshold:reorder,
   p_unit_cost_cents:unit?salesEuroToCents(unit,1_000_000_000):undefined,
   p_notes:inventoryFormText(form,'asset_notes',4000),
  }
 }catch{throw new PlatformOperationFailure('rejected',true)}
}
