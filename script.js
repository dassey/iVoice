/* =========================================================
   iVoice Web — Core, Settings, Invoice Form

   State lives in memory and is persisted to the single data
   file the user opened (see storage.js). No server, no cloud,
   no browser storage of invoice data.
   ========================================================= */
'use strict';

// ── Constants ─────────────────────────────────────────────

const DEFAULTS = {
  bizName:'', bizAddress:'', bizCityStateZip:'',
  bizPhone:'', bizEmail:'', bizWebsite:'', bizLogo:'',
  invPrefix:'INV-', invStart:1, dueDays:30, taxRate:0,
  notes:'Thank you for your business!',
  terms:'Net 30 — Payment due within 30 days.',
  enableDiscount:true, discountType:'percent',
  enableShipping:false, enableTerms:true, enableMaterialCost:false,
  accentColor:'#d4567a', fontFamily:"'Inter','Segoe UI',sans-serif",
  dateFormat:'MM/DD/YYYY',
};

let settings = {};
let discountType = 'percent';
let invoices = []; // array of saved invoice objects
let customers = []; // array of saved customer objects
let nextInvNum = '';  // next invoice number, stored in the data file
let confirmCallback = null;

// ── Helpers ───────────────────────────────────────────────
function fmt(n){ return Number(n).toFixed(2); }
function esc(s){
  if(!s) return '';
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function hexToRgb(hex){
  return { r:parseInt(hex.slice(1,3),16), g:parseInt(hex.slice(3,5),16), b:parseInt(hex.slice(5,7),16) };
}
function shiftColor(hex,amount,lighten=false){
  let {r,g,b}=hexToRgb(hex);
  if(lighten){r=Math.min(255,r+amount);g=Math.min(255,g+Math.round(amount*.8));b=Math.min(255,b+amount);}
  else{r=Math.max(0,r+amount);g=Math.max(0,g+amount);b=Math.max(0,b+amount);}
  return `#${r.toString(16).padStart(2,'0')}${g.toString(16).padStart(2,'0')}${b.toString(16).padStart(2,'0')}`;
}
function pad(n){ return String(n).padStart(2,'0'); }
function toInputDate(d){ return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`; }
function formatDisplay(ds){
  if(!ds) return '';
  const [y,m,d]=ds.split('-').map(Number);
  const dt=new Date(y,m-1,d);
  if(settings.dateFormat==='Month DD, YYYY')
    return dt.toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric'});
  return `${pad(m)}/${pad(d)}/${y}`;
}
function shortDate(ds){
  if(!ds) return 'NoDate';
  const [y,m,d]=ds.split('-').map(Number);
  const dt=new Date(y,m-1,d);
  return `${dt.toLocaleString('en-US',{month:'short'})}_${pad(d)}_${String(y).slice(-2)}`;
}
function generateUID(){
  return Date.now().toString(36)+Math.random().toString(36).slice(2,7);
}

// ── Persistence ───────────────────────────────────────────
// Every persist* call below simply marks the data file dirty;
// storage.js writes the whole workbook back to disk.
function persistSettings(){ DataFile.markDirty(); }
function persistInvoices(){ DataFile.markDirty(); }

function generateInvoiceNumber(){
  const p1=String(Math.floor(Math.random()*3)+1).padStart(2,'0');
  const p2=String(Math.floor(Math.random()*100000)).padStart(5,'0');
  return `${p1}-${p2}`;
}
function getNextInvoiceNumber(){
  if(!nextInvNum){ nextInvNum=generateInvoiceNumber(); DataFile.markDirty(); }
  return nextInvNum;
}
function bumpInvoiceNumber(){
  nextInvNum=generateInvoiceNumber();
  DataFile.markDirty();
}

// ── Data file <-> app state ───────────────────────────────
/** Replace everything on screen with the contents of a data file. */
function applyBundle(bundle){
  settings={...DEFAULTS,...(bundle.settings||{})};
  invoices=Array.isArray(bundle.invoices)?bundle.invoices:[];
  customers=(Array.isArray(bundle.customers)?bundle.customers:[])
    .filter(c=>c&&c.name)
    .map(c=>({...c,id:/^[A-Za-z0-9_-]+$/.test(String(c.id||''))?c.id:generateUID()}));
  nextInvNum=String(bundle.nextInvoiceNumber||'')||generateInvoiceNumber();
  if(!bundle.customers||!bundle.customers.length) addCustomersFromInvoices();
  applyTheme();
  populateSettingsForm();
  populateInvoiceHeader();
  document.getElementById('invoiceNumber').value=getNextInvoiceNumber();
  resetInvoiceForm();
  updateHistoryBadge();
  updateSaveCustomerBtn();
  renderCustomersView();
  renderHistoryView();
  renderAccountingView();
}

/** Everything storage.js needs in order to write the file. */
function collectBundle(){
  return {settings,invoices,customers,nextInvoiceNumber:nextInvNum};
}

// ── View Switching ────────────────────────────────────────
function showView(name){
  document.querySelectorAll('.view').forEach(v=>v.classList.remove('active'));
  document.getElementById('view-'+name).classList.add('active');
  document.querySelectorAll('.nav-btn').forEach(b=>b.classList.remove('active'));
  document.getElementById('nav'+name.charAt(0).toUpperCase()+name.slice(1)).classList.add('active');
  if(name==='history') renderHistoryView();
  if(name==='accounting') renderAccountingView();
  if(name==='customers') renderCustomersView();
  updateHistoryBadge();
}

function updateHistoryBadge(){
  const el=document.getElementById('historyBadge');
  if(el) el.textContent=invoices.length;
  const cb=document.getElementById('customersBadge');
  if(cb) cb.textContent=customers.length;
}

// ── Theme ─────────────────────────────────────────────────
function applyAccentColor(color){
  const root=document.documentElement;
  root.style.setProperty('--accent',color);
  root.style.setProperty('--accent-dark',shiftColor(color,-25));
  root.style.setProperty('--accent-light',shiftColor(color,100,true));
}
function applyFont(family){ document.documentElement.style.setProperty('--font-family',family); }
function applyTheme(){
  applyAccentColor(settings.accentColor||DEFAULTS.accentColor);
  applyFont(settings.fontFamily||DEFAULTS.fontFamily);
}

// ── Invoice Header ────────────────────────────────────────
function populateInvoiceHeader(){
  document.getElementById('dispBizName').textContent=settings.bizName||'Your Business';
  const brand=document.getElementById('brandName');
  if(brand) brand.textContent=settings.bizName||'iVoice';
  document.getElementById('dispBizAddress').textContent=[settings.bizAddress,settings.bizCityStateZip].filter(Boolean).join(', ');
  document.getElementById('dispBizPhone').textContent=settings.bizPhone||'';
  document.getElementById('dispBizEmail').textContent=settings.bizEmail||'';
  document.getElementById('dispBizWebsite').textContent=settings.bizWebsite||'';
  if(settings.bizLogo){
    document.getElementById('bizLogoPreview').src=settings.bizLogo;
    document.getElementById('bizLogoPreview').style.display='block';
    document.getElementById('bizLogoPlaceholder').style.display='none';
  } else {
    document.getElementById('bizLogoPreview').style.display='none';
    document.getElementById('bizLogoPlaceholder').style.display='';
  }
  document.getElementById('invoiceNumber').value=getNextInvoiceNumber();
  const today=new Date();
  document.getElementById('invoiceDate').value=toInputDate(today);
  const due=new Date(today);
  due.setDate(due.getDate()+(parseInt(settings.dueDays,10)||30));
  document.getElementById('dueDate').value=toInputDate(due);
  document.getElementById('taxRate').value=settings.taxRate||0;
  document.getElementById('invoiceNotes').value=settings.notes||'';
  document.getElementById('paymentTerms').value=settings.enableTerms!==false?(settings.terms||''):'';
  document.getElementById('paymentTermsWrap').style.display=settings.enableTerms!==false?'':'none';
  discountType=settings.discountType||'percent';
  document.getElementById('discountTypeBtn').textContent=discountType==='percent'?'%':'$';
  document.getElementById('discountRow').style.display=settings.enableDiscount?'':'none';
  document.getElementById('shippingRow').style.display=settings.enableShipping?'':'none';
  // Material cost column
  const showMat=settings.enableMaterialCost;
  document.getElementById('thMatCost').style.display=showMat?'':'none';
  document.getElementById('profitCard').style.display=showMat?'':'none';
  // Status select styling
  syncStatusSelectStyle(document.getElementById('invoiceStatus'));
  // Populate client suggestions from history
  populateClientSuggestions();
}

function populateClientSuggestions(){
  // Saved customers now drive the Client Name dropdown (see Saved Customers section).
  updateSaveCustomerBtn();
}

// ── Settings Form ─────────────────────────────────────────
function populateSettingsForm(){
  ['bizName','bizAddress','bizCityStateZip','bizPhone','bizEmail','bizWebsite',
   'invPrefix','invStart','dueDays','taxRate','notes','terms',
   'accentColor','fontFamily','dateFormat','discountType'].forEach(f=>{
    const el=document.getElementById('set_'+f);
    if(el&&settings[f]!==undefined) el.value=settings[f];
  });
  document.getElementById('set_enableDiscount').checked=!!settings.enableDiscount;
  document.getElementById('set_enableShipping').checked=!!settings.enableShipping;
  document.getElementById('set_enableTerms').checked=settings.enableTerms!==false;
  document.getElementById('set_enableMaterialCost').checked=!!settings.enableMaterialCost;
  if(settings.bizLogo){
    document.getElementById('settingsLogoPreview').src=settings.bizLogo;
    document.getElementById('settingsLogoPreview').style.display='block';
    document.getElementById('settingsLogoIcon').style.display='none';
  }
}

function saveSettings(){
  settings.bizName=document.getElementById('set_bizName').value.trim();
  settings.bizAddress=document.getElementById('set_bizAddress').value.trim();
  settings.bizCityStateZip=document.getElementById('set_bizCityStateZip').value.trim();
  settings.bizPhone=document.getElementById('set_bizPhone').value.trim();
  settings.bizEmail=document.getElementById('set_bizEmail').value.trim();
  settings.bizWebsite=document.getElementById('set_bizWebsite').value.trim();
  settings.invPrefix=document.getElementById('set_invPrefix').value.trim()||'INV-';
  settings.invStart=parseInt(document.getElementById('set_invStart').value,10)||1;
  settings.dueDays=parseInt(document.getElementById('set_dueDays').value,10)||30;
  settings.taxRate=parseFloat(document.getElementById('set_taxRate').value)||0;
  settings.notes=document.getElementById('set_notes').value;
  settings.terms=document.getElementById('set_terms').value;
  settings.enableDiscount=document.getElementById('set_enableDiscount').checked;
  settings.enableShipping=document.getElementById('set_enableShipping').checked;
  settings.enableTerms=document.getElementById('set_enableTerms').checked;
  settings.discountType=document.getElementById('set_discountType').value;
  settings.enableMaterialCost=document.getElementById('set_enableMaterialCost').checked;
  settings.accentColor=document.getElementById('set_accentColor').value;
  settings.fontFamily=document.getElementById('set_fontFamily').value;
  settings.dateFormat=document.getElementById('set_dateFormat').value;
  persistSettings();
  applyTheme();
  populateInvoiceHeader();
  showToast('Settings saved!','success');
}

function resetSettings(){
  showConfirm('Reset Settings','Reset all settings to defaults? Invoice history is NOT affected.',()=>{
    settings={...DEFAULTS};
    nextInvNum=generateInvoiceNumber();
    document.getElementById('invoiceNumber').value=nextInvNum;
    persistSettings();
    populateSettingsForm();
    applyTheme();
    populateInvoiceHeader();
    showToast('Settings reset to defaults.','info');
  });
}

// ── Logo ──────────────────────────────────────────────────
function handleLogoUpload(event){
  const file=event.target.files[0];
  if(!file) return;
  if(file.size>2*1024*1024){showToast('Logo must be under 2 MB.','error');return;}
  const reader=new FileReader();
  reader.onload=e=>{
    const b64=e.target.result;
    settings.bizLogo=b64; persistSettings();
    document.getElementById('settingsLogoPreview').src=b64;
    document.getElementById('settingsLogoPreview').style.display='block';
    document.getElementById('settingsLogoIcon').style.display='none';
    document.getElementById('bizLogoPreview').src=b64;
    document.getElementById('bizLogoPreview').style.display='block';
    document.getElementById('bizLogoPlaceholder').style.display='none';
    showToast('Logo uploaded!','success');
  };
  reader.readAsDataURL(file);
}
function removeLogo(){
  settings.bizLogo=''; persistSettings();
  document.getElementById('settingsLogoPreview').src='';
  document.getElementById('settingsLogoPreview').style.display='none';
  document.getElementById('settingsLogoIcon').style.display='';
  document.getElementById('bizLogoPreview').style.display='none';
  document.getElementById('bizLogoPlaceholder').style.display='';
  document.getElementById('logoUpload').value='';
  showToast('Logo removed.','info');
}

// ── Line Items ────────────────────────────────────────────
let rowId=0;
function addItemRow(desc='',qty=1,price=0,matCost=0){
  const tbody=document.getElementById('itemsBody');
  const empty=tbody.querySelector('.empty-row');
  if(empty) empty.remove();
  const id=++rowId;
  const total=(parseFloat(qty)*parseFloat(price))||0;
  const showMat=settings.enableMaterialCost;
  const tr=document.createElement('tr');
  tr.dataset.rowId=id;
  tr.innerHTML=`
    <td class="col-desc" data-label="Description"><input type="text" value="${esc(desc)}" placeholder="Item description" oninput="recalculate()" /></td>
    <td class="col-qty" data-label="Qty"><input type="number" value="${qty}" min="0" step="1" inputmode="decimal" oninput="recalcTotalsRow(this)" /></td>
    <td class="col-price" data-label="Price"><input type="number" value="${price}" min="0" step="0.01" inputmode="decimal" oninput="recalcTotalsRow(this)" /></td>
    <td class="col-matcost" data-label="Material" data-matcost style="display:${showMat?'':'none'}"><input type="number" value="${matCost}" min="0" step="0.01" inputmode="decimal" placeholder="0.00" oninput="recalculate()" /></td>
    <td class="col-total" data-label="Line total" data-row="${id}">$${fmt(total)}</td>
    <td class="col-action">
      <button class="btn btn-icon btn-danger" title="Remove row" onclick="removeRow(this)">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    </td>`;
  tbody.appendChild(tr);
  recalculate();
}

function recalcTotalsRow(input){
  const tr=input.closest('tr');
  const qty=parseFloat(tr.querySelector('td.col-qty input').value)||0;
  const price=parseFloat(tr.querySelector('td.col-price input').value)||0;
  const cell=tr.querySelector('td.col-total');
  if(cell) cell.textContent='$'+fmt(qty*price);
  recalculate();
}

function removeRow(btn){
  btn.closest('tr').remove();
  if(!document.querySelectorAll('#itemsBody tr').length) addEmptyState();
  recalculate();
}
function addEmptyState(){
  const tbody=document.getElementById('itemsBody');
  const tr=document.createElement('tr');
  tr.className='empty-row';
  tr.innerHTML='<td colspan="6">No items yet — click "Add Item" to get started.</td>';
  tbody.appendChild(tr);
}
function getRows(){ return Array.from(document.querySelectorAll('#itemsBody tr:not(.empty-row)')); }

// ── Calculation Engine ────────────────────────────────────
function recalculate(){
  let subtotal=0, totalMaterials=0;
  getRows().forEach(tr=>{
    const qty=parseFloat(tr.querySelector('td.col-qty input')?.value)||0;
    const price=parseFloat(tr.querySelector('td.col-price input')?.value)||0;
    const matInput=tr.querySelector('td.col-matcost input');
    const matCost=matInput?parseFloat(matInput.value)||0:0;
    const rowTotal=qty*price;
    const cell=tr.querySelector('td.col-total');
    if(cell) cell.textContent='$'+fmt(rowTotal);
    subtotal+=rowTotal;
    totalMaterials+=matCost*qty;
  });

  document.getElementById('subtotalDisplay').textContent='$'+fmt(subtotal);

  // Discount
  let discountAmt=0;
  if(settings.enableDiscount){
    const dVal=parseFloat(document.getElementById('discountValue')?.value)||0;
    discountAmt=discountType==='percent'?subtotal*(dVal/100):dVal;
    discountAmt=Math.min(discountAmt,subtotal);
  }
  const afterDiscount=subtotal-discountAmt;
  const taxPct=parseFloat(document.getElementById('taxRate')?.value)||0;
  const taxAmt=afterDiscount*(taxPct/100);
  const shipping=settings.enableShipping?parseFloat(document.getElementById('shippingValue')?.value)||0:0;
  const total=afterDiscount+taxAmt+shipping;

  document.getElementById('totalDisplay').textContent='$'+fmt(total);
  document.getElementById('sumItems').textContent=getRows().length;
  document.getElementById('sumDiscount').textContent=discountAmt>0?'-$'+fmt(discountAmt):'–';
  document.getElementById('sumTax').textContent=taxAmt>0?'$'+fmt(taxAmt):'–';
  document.getElementById('sumShipping').textContent=shipping>0?'$'+fmt(shipping):'–';

  // Profit summary
  if(settings.enableMaterialCost){
    const grossProfit=total-totalMaterials;
    const margin=total>0?(grossProfit/total*100):0;
    document.getElementById('profitRevenue').textContent='$'+fmt(total);
    document.getElementById('profitMaterials').textContent='$'+fmt(totalMaterials);
    document.getElementById('profitGross').textContent='$'+fmt(grossProfit);
    document.getElementById('profitMargin').textContent=margin.toFixed(1)+'%';
  }
}

function toggleDiscountType(){
  discountType=discountType==='percent'?'flat':'percent';
  document.getElementById('discountTypeBtn').textContent=discountType==='percent'?'%':'$';
  recalculate();
}

// ── Status Select Styling ─────────────────────────────────
function syncStatusSelectStyle(sel){
  if(!sel) return;
  sel.className='status-select status-'+sel.value.toLowerCase();
  sel.onchange=()=>syncStatusSelectStyle(sel);
}

// ── Collect Invoice Data ──────────────────────────────────
function collectInvoiceData(){
  let subtotal=0, totalMaterials=0;
  const items=getRows().map(tr=>{
    const desc=tr.querySelector('td.col-desc input')?.value||'';
    const qty=parseFloat(tr.querySelector('td.col-qty input')?.value)||0;
    const price=parseFloat(tr.querySelector('td.col-price input')?.value)||0;
    const matInput=tr.querySelector('td.col-matcost input');
    const materialCost=matInput?parseFloat(matInput.value)||0:0;
    const total=qty*price;
    subtotal+=total;
    totalMaterials+=materialCost*qty;
    return{desc,qty,price,materialCost,total};
  });

  const dVal=parseFloat(document.getElementById('discountValue')?.value)||0;
  let discountAmt=0;
  if(settings.enableDiscount){
    discountAmt=discountType==='percent'?subtotal*(dVal/100):dVal;
    discountAmt=Math.min(discountAmt,subtotal);
  }
  const taxPct=parseFloat(document.getElementById('taxRate')?.value)||0;
  const taxAmt=(subtotal-discountAmt)*(taxPct/100);
  const shipping=settings.enableShipping?parseFloat(document.getElementById('shippingValue')?.value)||0:0;
  const total=subtotal-discountAmt+taxAmt+shipping;
  const grossProfit=total-totalMaterials;

  return{
    invNum:document.getElementById('invoiceNumber').value.trim(),
    invDate:document.getElementById('invoiceDate').value,
    dueDate:document.getElementById('dueDate').value,
    status:document.getElementById('invoiceStatus').value,
    clientName:document.getElementById('clientName').value.trim(),
    clientCompany:document.getElementById('clientCompany').value.trim(),
    clientAddress:document.getElementById('clientAddress').value.trim(),
    clientEmail:document.getElementById('clientEmail').value.trim(),
    clientPhone:document.getElementById('clientPhone').value.trim(),
    items,subtotal,discountAmt,discountType,
    taxPct,taxAmt,shipping,total,
    totalMaterials,grossProfit,
    notes:document.getElementById('invoiceNotes').value,
    terms:document.getElementById('paymentTerms').value,
    logo:settings.bizLogo||'',
  };
}

// ── Clear Form ────────────────────────────────────────────
// Empties the invoice form without asking. Used by Clear (after its
// confirmation) and when a different data file is opened.
function resetInvoiceForm(){
  document.getElementById('clientName').value='';
  document.getElementById('clientCompany').value='';
  document.getElementById('clientAddress').value='';
  document.getElementById('clientEmail').value='';
  document.getElementById('clientPhone').value='';
  delete document.getElementById('clientName').dataset.customerId;
  updateSaveCustomerBtn();
  document.getElementById('itemsBody').innerHTML='';
  addEmptyState();
  document.getElementById('discountValue').value=0;
  document.getElementById('taxRate').value=settings.taxRate||0;
  document.getElementById('shippingValue').value=0;
  document.getElementById('invoiceNotes').value=settings.notes||'';
  document.getElementById('paymentTerms').value=settings.terms||'';
  document.getElementById('invoiceStatus').value='Draft';
  syncStatusSelectStyle(document.getElementById('invoiceStatus'));
  recalculate();
}

function clearForm(){
  showConfirm('Clear Form','Clear all invoice data? This cannot be undone.',()=>{
    resetInvoiceForm();
    showToast('Form cleared.','info');
  });
}

//  Save Invoice 
function saveInvoice(){
  const d=collectInvoiceData();
  if(!d.clientName && d.items.length===0){
    showToast('Add at least a client name or one item before saving.','error'); return;
  }
  // Check if this invoiceNumber already exists  update it
  const existingIdx=invoices.findIndex(inv=>inv.invNum===d.invNum);
  const record={
    id: existingIdx>=0 ? invoices[existingIdx].id : generateUID(),
    savedAt: new Date().toISOString(),
    ...d,
  };
  if(existingIdx>=0){
    invoices[existingIdx]=record;
    showToast(`Invoice ${d.invNum} updated in history.`,'success');
  } else {
    invoices.unshift(record);
    showToast(`Invoice ${d.invNum} saved to history!`,'success');
  }
  persistInvoices();
  rememberCustomerFromInvoice(d);
  updateHistoryBadge();
}

//  Load Invoice into Form 
function loadInvoice(id){
  const inv=invoices.find(i=>i.id===id);
  if(!inv){showToast('Invoice not found.','error');return;}
  // Populate form fields
  document.getElementById('invoiceNumber').value=inv.invNum||'';
  document.getElementById('invoiceDate').value=inv.invDate||'';
  document.getElementById('dueDate').value=inv.dueDate||'';
  document.getElementById('invoiceStatus').value=inv.status||'Draft';
  syncStatusSelectStyle(document.getElementById('invoiceStatus'));
  document.getElementById('clientName').value=inv.clientName||'';
  document.getElementById('clientCompany').value=inv.clientCompany||'';
  document.getElementById('clientAddress').value=inv.clientAddress||'';
  document.getElementById('clientEmail').value=inv.clientEmail||'';
  document.getElementById('clientPhone').value=inv.clientPhone||'';
  linkFormToCustomer();
  // Clear and repopulate items
  document.getElementById('itemsBody').innerHTML='';
  rowId=0;
  if(inv.items&&inv.items.length>0){
    inv.items.forEach(it=>addItemRow(it.desc,it.qty,it.price,it.materialCost||0));
  } else {
    addEmptyState();
  }
  // Restore discount/tax/shipping
  discountType=inv.discountType||'percent';
  document.getElementById('discountTypeBtn').textContent=discountType==='percent'?'%':'$';
  document.getElementById('discountValue').value=inv.discountAmt||0;
  document.getElementById('taxRate').value=inv.taxPct||0;
  document.getElementById('shippingValue').value=inv.shipping||0;
  document.getElementById('invoiceNotes').value=inv.notes||'';
  document.getElementById('paymentTerms').value=inv.terms||'';
  recalculate();
  showView('invoice');
  showToast(`Loaded invoice ${inv.invNum}.`,'success');
}

//  Delete Invoice 
function deleteInvoice(id){
  const inv=invoices.find(i=>i.id===id);
  if(!inv) return;
  showConfirm('Delete Invoice',`Delete invoice ${inv.invNum} for ${inv.clientName||'Unknown Client'}? This cannot be undone.`,()=>{
    invoices=invoices.filter(i=>i.id!==id);
    persistInvoices();
    updateHistoryBadge();
    renderHistoryView();
    showToast('Invoice deleted.','info');
  });
}

//  Update Invoice Status 
function cycleStatus(id){
  const inv=invoices.find(i=>i.id===id);
  if(!inv) return;
  const cycle=['Draft','Sent','Paid','Overdue'];
  const idx=cycle.indexOf(inv.status||'Draft');
  inv.status=cycle[(idx+1)%cycle.length];
  persistInvoices();
  renderHistoryView();
  showToast(`Status  ${inv.status}`,'success');
}

//  Clear All Invoices 
function clearAllInvoices(){
  showConfirm('Delete ALL Invoices','This will permanently delete ALL saved invoices. This CANNOT be undone.',()=>{
    invoices=[];
    persistInvoices();
    updateHistoryBadge();
    renderHistoryView();
    showToast('All invoices deleted.','info');
  });
}

//  Download PDF from History 
function downloadPDFFromHistory(id){
  const inv=invoices.find(i=>i.id===id);
  if(!inv){showToast('Invoice not found.','error');return;}
  loadInvoice(id);
  setTimeout(()=>downloadPDF(),200);
}

//  Export / Import Data 
function exportAllData(){
  const blob=new Blob([JSON.stringify({settings,invoices,customers},null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url; a.download='ivoice-backup-'+new Date().toISOString().slice(0,10)+'.json';
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast('Backup exported!','success');
}
function importAllData(event){
  const file=event.target.files[0];
  if(!file) return;
  const reader=new FileReader();
  reader.onload=e=>{
    try{
      // Same sanitizing boundary the data-file loader uses: a backup
      // file is untrusted input.
      const data=sanitizeBundle(JSON.parse(e.target.result));
      settings={...DEFAULTS,...data.settings};
      invoices=data.invoices;
      customers=data.customers;
      if(!customers.length&&invoices.length) addCustomersFromInvoices();
      persistSettings();
      applyTheme();
      populateSettingsForm();
      populateInvoiceHeader();
      renderHistoryView();
      updateHistoryBadge();
      renderCustomersView();
      updateSaveCustomerBtn();
      showToast('Backup restored successfully!','success');
    }catch(err){
      showToast('Import failed  invalid file.','error');
    }
  };
  reader.readAsText(file);
  event.target.value='';
}

//  Export CSV 
function exportCSV(){
  if(invoices.length===0){showToast('No invoices to export.','error');return;}
  const cols=['Invoice #','Date','Due Date','Status','Client','Company','Address','Email','Phone','Subtotal','Discount','Tax','Shipping','Total','Materials','Gross Profit','Notes'];
  const rows=invoices.map(inv=>[
    inv.invNum,inv.invDate,inv.dueDate,inv.status,
    inv.clientName,inv.clientCompany,inv.clientAddress,inv.clientEmail,inv.clientPhone,
    fmt(inv.subtotal),fmt(inv.discountAmt),fmt(inv.taxAmt),fmt(inv.shipping),fmt(inv.total),
    fmt(inv.totalMaterials||0),fmt(inv.grossProfit||0),
    (inv.notes||'').replace(/\n/g,' '),
  ].map(v=>`"${String(v||'').replace(/"/g,'""')}"`));
  const csv=[cols.map(c=>`"${c}"`).join(','),...rows.map(r=>r.join(','))].join('\n');
  const blob=new Blob([csv],{type:'text/csv'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url; a.download='invoices-'+new Date().toISOString().slice(0,10)+'.csv';
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast('CSV exported!','success');
}

//  Render History View 
function renderHistoryView(){
  const container=document.getElementById('historyContainer');
  if(!container) return;
  const search=(document.getElementById('historySearch')?.value||'').toLowerCase();
  const statusF=document.getElementById('historyStatusFilter')?.value||'';
  const dateFrom=document.getElementById('historyDateFrom')?.value||'';
  const dateTo=document.getElementById('historyDateTo')?.value||'';

  let filtered=invoices.filter(inv=>{
    if(search && !inv.invNum?.toLowerCase().includes(search) && !inv.clientName?.toLowerCase().includes(search)) return false;
    if(statusF && inv.status!==statusF) return false;
    if(dateFrom && inv.invDate<dateFrom) return false;
    if(dateTo && inv.invDate>dateTo) return false;
    return true;
  });

  if(filtered.length===0){
    container.innerHTML=`<div class="history-empty"><svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#d1d5db" stroke-width="1.5"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg><p>No invoices found.</p><span>Save your first invoice from the Invoice Generator tab.</span></div>`;
    return;
  }

  const statusBadge=s=>`<span class="badge badge-${(s||'draft').toLowerCase()}">${s||'Draft'}</span>`;
  const rows=filtered.map(inv=>`
    <tr>
      <td data-label="Invoice"><strong>${esc(inv.invNum)}</strong></td>
      <td data-label="Date">${formatDisplay(inv.invDate)}</td>
      <td data-label="Due">${formatDisplay(inv.dueDate)}</td>
      <td data-label="Client">${esc(inv.clientName)||'<em style="color:#9ca3af"></em>'}</td>
      <td data-label="Total" style="font-weight:600">$${fmt(inv.total)}</td>
      <td data-label="Materials">${inv.totalMaterials?'$'+fmt(inv.totalMaterials):''}</td>
      <td data-label="Profit">${inv.grossProfit!=null&&inv.totalMaterials?'$'+fmt(inv.grossProfit):''}</td>
      <td data-label="Status">
        <button class="badge badge-${safeStatus(inv.status).toLowerCase()} badge-btn" onclick="cycleStatus('${safeId(inv.id)}')" title="Click to cycle status">${esc(safeStatus(inv.status))}</button>
      </td>
      <td class="hist-actions">
        <button class="btn btn-secondary btn-sm" onclick="loadInvoice('${safeId(inv.id)}')" title="Load into form">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          Load
        </button>
        <button class="btn btn-outline btn-sm" onclick="downloadPDFFromHistory('${safeId(inv.id)}')" title="Download PDF">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
          PDF
        </button>
        <button class="btn btn-danger btn-sm" onclick="deleteInvoice('${safeId(inv.id)}')" title="Delete">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>
        </button>
      </td>
    </tr>`).join('');

  container.innerHTML=`
    <div class="table-wrap">
      <table class="history-table">
        <thead><tr>
          <th>Invoice #</th><th>Date</th><th>Due</th><th>Client</th>
          <th>Total</th><th>Materials</th><th>Profit</th><th>Status</th><th>Actions</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <div class="history-footer">Showing ${filtered.length} of ${invoices.length} invoices</div>`;
}

function clearHistoryFilters(){
  document.getElementById('historySearch').value='';
  document.getElementById('historyStatusFilter').value='';
  document.getElementById('historyDateFrom').value='';
  document.getElementById('historyDateTo').value='';
  renderHistoryView();
}

//  Render Accounting View 
function renderAccountingView(){
  const period=document.getElementById('acctPeriodFilter')?.value||'all';
  const now=new Date();
  const filtered=invoices.filter(inv=>{
    if(period==='all') return true;
    const d=new Date(inv.invDate||inv.savedAt);
    if(period==='thisYear') return d.getFullYear()===now.getFullYear();
    if(period==='thisMonth') return d.getFullYear()===now.getFullYear()&&d.getMonth()===now.getMonth();
    if(period==='last3'){const c=new Date(now);c.setMonth(c.getMonth()-3);return d>=c;}
    if(period==='last6'){const c=new Date(now);c.setMonth(c.getMonth()-6);return d>=c;}
    return true;
  });

  const totalInvoiced=filtered.reduce((s,i)=>s+(i.total||0),0);
  const totalPaid=filtered.filter(i=>i.status==='Paid').reduce((s,i)=>s+(i.total||0),0);
  const totalOutstanding=filtered.filter(i=>i.status==='Sent'||i.status==='Overdue').reduce((s,i)=>s+(i.total||0),0);
  const totalMaterials=filtered.reduce((s,i)=>s+(i.totalMaterials||0),0);
  const totalProfit=filtered.reduce((s,i)=>s+(i.grossProfit||i.total||0),0);
  const invCount=filtered.length;

  // Stat cards
  const statsEl=document.getElementById('acctStats');
  if(statsEl) statsEl.innerHTML=`
    <div class="stat-card"><div class="stat-value">$${fmt(totalInvoiced)}</div><div class="stat-label">Total Invoiced</div><div class="stat-sub">${invCount} invoice${invCount!==1?'s':''}</div></div>
    <div class="stat-card stat-green"><div class="stat-value">$${fmt(totalPaid)}</div><div class="stat-label">Total Paid</div><div class="stat-sub">${filtered.filter(i=>i.status==='Paid').length} invoices</div></div>
    <div class="stat-card stat-amber"><div class="stat-value">$${fmt(totalOutstanding)}</div><div class="stat-label">Outstanding</div><div class="stat-sub">${filtered.filter(i=>i.status==='Sent'||i.status==='Overdue').length} invoices</div></div>
    <div class="stat-card stat-purple"><div class="stat-value">$${fmt(totalProfit)}</div><div class="stat-label">Gross Profit</div><div class="stat-sub">${totalInvoiced>0?(totalProfit/totalInvoiced*100).toFixed(1):'0'}% margin</div></div>`;

  // Monthly chart  last 6 months
  const months=[];
  for(let i=5;i>=0;i--){
    const d=new Date(now.getFullYear(),now.getMonth()-i,1);
    months.push({label:d.toLocaleString('en-US',{month:'short'}),year:d.getFullYear(),month:d.getMonth(),total:0});
  }
  invoices.forEach(inv=>{
    if(!inv.invDate) return;
    const [y,m]=inv.invDate.split('-').map(Number);
    const slot=months.find(s=>s.year===y&&s.month===m-1);
    if(slot) slot.total+=(inv.total||0);
  });
  const maxVal=Math.max(...months.map(m=>m.total),1);
  const chartEl=document.getElementById('monthlyChart');
  if(chartEl) chartEl.innerHTML=months.map(m=>`
    <div class="bar-col">
      <div class="bar-label-val">${m.total>0?'$'+fmt(m.total):''}</div>
      <div class="bar-wrap"><div class="bar-fill" style="height:${Math.max(4,m.total/maxVal*100)}%"></div></div>
      <div class="bar-label">${m.label}</div>
    </div>`).join('');

  // Top Clients
  const clientMap={};
  filtered.forEach(inv=>{
    const name=inv.clientName||'Unknown';
    if(!clientMap[name]) clientMap[name]={total:0,count:0};
    clientMap[name].total+=(inv.total||0);
    clientMap[name].count++;
  });
  const topClients=Object.entries(clientMap).sort((a,b)=>b[1].total-a[1].total).slice(0,5);
  const topEl=document.getElementById('topClientsList');
  if(topEl){
    if(topClients.length===0){topEl.innerHTML='<p style="color:var(--text-secondary);font-size:13px">No invoices yet.</p>';
    } else {
      const maxC=topClients[0][1].total||1;
      topEl.innerHTML=topClients.map(([name,data])=>`
        <div class="client-row">
          <div class="client-info"><span class="client-name">${esc(name)}</span><span class="client-cnt">${data.count} invoice${data.count!==1?'s':''}</span></div>
          <div class="client-bar-wrap"><div class="client-bar" style="width:${Math.max(4,data.total/maxC*100)}%"></div></div>
          <span class="client-total">$${fmt(data.total)}</span>
        </div>`).join('');
    }
  }

  // Status breakdown
  const statusCounts={Draft:0,Sent:0,Paid:0,Overdue:0};
  filtered.forEach(inv=>{ if(statusCounts[inv.status]!==undefined) statusCounts[inv.status]++; });
  const sbEl=document.getElementById('statusBreakdown');
  if(sbEl) sbEl.innerHTML=Object.entries(statusCounts).map(([s,c])=>`
    <div class="status-stat"><span class="badge badge-${s.toLowerCase()}">${s}</span><strong>${c}</strong></div>`).join('');

  // Recent invoices (last 5)
  const recent=filtered.slice(0,5);
  const rtEl=document.getElementById('acctRecentTable');
  if(rtEl){
    if(recent.length===0){rtEl.innerHTML='<p style="padding:20px;color:var(--text-secondary);font-size:13px">No invoices yet.</p>';}
    else{
      rtEl.innerHTML=`<table class="history-table"><thead><tr><th>Invoice #</th><th>Date</th><th>Client</th><th>Total</th><th>Status</th></tr></thead><tbody>
        ${recent.map(inv=>`<tr>
          <td data-label="Invoice"><strong>${esc(inv.invNum)}</strong></td>
          <td data-label="Date">${formatDisplay(inv.invDate)}</td>
          <td data-label="Client">${esc(inv.clientName)||''}</td>
          <td data-label="Total">$${fmt(inv.total)}</td>
          <td data-label="Status"><span class="badge badge-${safeStatus(inv.status).toLowerCase()}">${esc(safeStatus(inv.status))}</span></td>
        </tr>`).join('')}
      </tbody></table>`;
    }
  }
}

//  Preview Modal 
function openPreview(){
  const d=collectInvoiceData();
  document.getElementById('previewContent').innerHTML=buildPreviewHTML(d);
  document.getElementById('previewModal').classList.add('open');
  document.body.style.overflow='hidden';
}
function closePreview(){ document.getElementById('previewModal').classList.remove('open'); document.body.style.overflow=''; }
function closePreviewOnBg(e){ if(e.target===document.getElementById('previewModal')) closePreview(); }

function buildPreviewHTML(d){
  const accent=settings.accentColor||'#d4567a';
  const logo=safeImage(d.logo);
  const logoTag=logo?`<img class="preview-logo" src="${esc(logo)}" alt="Logo" />`:`<div style="width:80px;height:80px;background:#f3f4f6;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:11px;color:#9ca3af;text-align:center;">No Logo</div>`;
  const itemsRows=d.items.map(it=>`<tr><td>${esc(it.desc)||'<em style="color:#9ca3af"></em>'}</td><td style="text-align:right">${it.qty}</td><td style="text-align:right">$${fmt(it.price)}</td><td style="text-align:right;font-weight:600">$${fmt(it.total)}</td></tr>`).join('')||`<tr><td colspan="4" style="text-align:center;color:#9ca3af;padding:16px">No items</td></tr>`;
  let totalsRows=`<tr><td class="tot-label">Subtotal</td><td>$${fmt(d.subtotal)}</td></tr>`;
  if(d.discountAmt>0) totalsRows+=`<tr><td class="tot-label">Discount</td><td style="color:#ef4444">$${fmt(d.discountAmt)}</td></tr>`;
  if(d.taxAmt>0) totalsRows+=`<tr><td class="tot-label">Tax (${d.taxPct}%)</td><td>$${fmt(d.taxAmt)}</td></tr>`;
  if(d.shipping>0) totalsRows+=`<tr><td class="tot-label">Shipping</td><td>$${fmt(d.shipping)}</td></tr>`;
  totalsRows+=`<tr class="tot-divider"></tr><tr class="tot-grand"><td>TOTAL</td><td>$${fmt(d.total)}</td></tr>`;
  const clientBlock=[d.clientName,d.clientCompany,d.clientAddress,d.clientEmail,d.clientPhone].filter(Boolean).map(esc).join('<br>');
  const bizBlock=[settings.bizAddress,settings.bizCityStateZip,settings.bizPhone,settings.bizEmail,settings.bizWebsite].filter(Boolean).map(esc).join('<br>');
  return `<div class="invoice-paper"><div class="preview-header">${logoTag}<div><div class="preview-biz-name">${esc(settings.bizName||'Your Business')}</div><div class="preview-biz-detail">${bizBlock}</div></div><div class="preview-inv-block"><div class="preview-inv-title">INVOICE</div><div class="preview-inv-meta"><div><strong>Invoice #</strong>&nbsp;${esc(d.invNum)}</div><div><strong>Date</strong>&nbsp;${formatDisplay(d.invDate)}</div><div><strong>Due</strong>&nbsp;${formatDisplay(d.dueDate)}</div></div></div></div><div class="preview-bill-section"><div><div class="preview-bill-label">Bill To</div>${d.clientName?`<div class="preview-bill-name">${esc(d.clientName)}</div><div class="preview-bill-detail">${clientBlock}</div>`:'<div style="color:#9ca3af;font-style:italic">No client info provided</div>'}</div><div></div></div><table class="preview-items"><thead><tr><th style="width:50%">Description</th><th style="text-align:right">Qty</th><th style="text-align:right">Unit Price</th><th style="text-align:right">Total</th></tr></thead><tbody>${itemsRows}</tbody></table><div class="preview-totals"><table>${totalsRows}</table></div><div class="preview-footer"><div><div class="preview-footer-label">Notes</div><div class="preview-footer-text">${esc(d.notes)||''}</div></div><div><div class="preview-footer-label">Payment Terms</div><div class="preview-footer-text">${esc(d.terms)||''}</div></div></div></div>`;
}

//  Confirm Modal 
function showConfirm(title,message,onOk){
  document.getElementById('confirmTitle').textContent=title;
  document.getElementById('confirmMessage').textContent=message;
  confirmCallback=onOk;
  document.getElementById('confirmModal').classList.add('open');
  document.body.style.overflow='hidden';
}
function closeConfirm(){ document.getElementById('confirmModal').classList.remove('open'); document.body.style.overflow=''; confirmCallback=null; }
function closeConfirmOnBg(e){ if(e.target===document.getElementById('confirmModal')) closeConfirm(); }
document.addEventListener('DOMContentLoaded',()=>{
  document.getElementById('confirmOkBtn').addEventListener('click',()=>{ if(confirmCallback) confirmCallback(); closeConfirm(); });
});

//  Toast 
function showToast(msg,type='info'){
  const icons={
    success:'<svg class="toast-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>',
    error:'<svg class="toast-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>',
    info:'<svg class="toast-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>',
  };
  const container=document.getElementById('toastContainer');
  const toast=document.createElement('div');
  toast.className=`toast ${type}`;
  toast.innerHTML=(icons[type]||'')+`<span>${esc(msg)}</span>`;
  container.appendChild(toast);
  setTimeout(()=>{ toast.classList.add('hide'); setTimeout(()=>toast.remove(),300); },3200);
}

//  PDF Generation 
async function downloadPDF(){
  showToast('Generating PDF','info');
  const d=collectInvoiceData();
  try{
    const{PDFDocument,rgb,StandardFonts}=PDFLib;
    const pdfDoc=await PDFDocument.create();
    const page=pdfDoc.addPage([612,792]);
    const fontBold=await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const fontReg=await pdfDoc.embedFont(StandardFonts.Helvetica);
    const{width,height}=page.getSize();
    const ax=settings.accentColor||'#d4567a';
    const ac=hexToRgb(ax);
    const accentRgb=rgb(ac.r/255,ac.g/255,ac.b/255);
    const whiteRgb=rgb(1,1,1),blackRgb=rgb(0,0,0),grayRgb=rgb(0.42,0.44,0.50),lightRgb=rgb(0.96,0.96,0.97);
    let y=height;
    const bannerH=110;
    page.drawRectangle({x:0,y:y-bannerH,width,height:bannerH,color:accentRgb});
    let bizTextX=40;
    const logoSize=76,logoPad=12;
    if(d.logo&&(d.logo.startsWith('data:image/png')||d.logo.startsWith('data:image/jpeg')||d.logo.startsWith('data:image/jpg'))){
      try{
        const b64=d.logo.split(',')[1];
        const imgBytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
        let img=d.logo.startsWith('data:image/png')?await pdfDoc.embedPng(imgBytes):await pdfDoc.embedJpg(imgBytes);
        const dims=img.scaleToFit(logoSize,logoSize);
        page.drawImage(img,{x:40,y:y-bannerH+(bannerH-dims.height)/2,width:dims.width,height:dims.height});
        bizTextX=40+dims.width+logoPad;
      }catch(e){}
    }
    page.drawText(settings.bizName||'Your Business',{x:bizTextX,y:y-40,font:fontBold,size:18,color:whiteRgb});
    let bizY=y-58;
    [settings.bizAddress&&settings.bizCityStateZip?`${settings.bizAddress}, ${settings.bizCityStateZip}`:settings.bizAddress||settings.bizCityStateZip,settings.bizPhone,settings.bizEmail,settings.bizWebsite].filter(Boolean).forEach(line=>{
      page.drawText(line,{x:bizTextX,y:bizY,font:fontReg,size:9,color:whiteRgb});bizY-=13;
    });
    page.drawText('INVOICE',{x:width-40-fontBold.widthOfTextAtSize('INVOICE',26),y:y-40,font:fontBold,size:26,color:whiteRgb});
    let metaY=y-64;
    [`Invoice #: ${d.invNum}`,`Date: ${formatDisplay(d.invDate)}`,`Due: ${formatDisplay(d.dueDate)}`].forEach(line=>{
      page.drawText(line,{x:width-40-fontReg.widthOfTextAtSize(line,9),y:metaY,font:fontReg,size:9,color:whiteRgb});metaY-=13;
    });
    y-=bannerH+24;
    page.drawText('BILL TO',{x:40,y,font:fontBold,size:8,color:accentRgb}); y-=14;
    const billLines=[d.clientName,d.clientCompany,d.clientAddress,d.clientEmail,d.clientPhone].filter(Boolean);
    if(billLines.length===0) billLines.push('No client info provided');
    billLines.forEach((line,i)=>{
      page.drawText(line,{x:40,y,font:i===0?fontBold:fontReg,size:10,color:i===0?blackRgb:grayRgb});y-=13;
    });
    y-=20;
    const tableLeft=40,tableRight=width-40,tableW=tableRight-tableLeft;
    const colWidths=[tableW*.50,tableW*.12,tableW*.20,tableW*.18];
    const colX=[tableLeft,tableLeft+colWidths[0],tableLeft+colWidths[0]+colWidths[1],tableLeft+colWidths[0]+colWidths[1]+colWidths[2]];
    const headerH=22;
    page.drawRectangle({x:tableLeft,y:y-headerH,width:tableW,height:headerH,color:accentRgb});
    ['Description','Qty','Unit Price','Total'].forEach((h,i)=>{
      const tx=i===0?colX[i]+6:colX[i]+colWidths[i]-fontBold.widthOfTextAtSize(h,9)-6;
      page.drawText(h,{x:tx,y:y-15,font:fontBold,size:9,color:whiteRgb});
    });
    y-=headerH;
    const rowH=20;
    if(d.items.length===0){page.drawText('No items',{x:tableLeft+6,y:y-14,font:fontReg,size:9,color:grayRgb});y-=rowH;}
    d.items.forEach((it,idx)=>{
      const rowColor=idx%2===0?rgb(1,1,1):lightRgb;
      page.drawRectangle({x:tableLeft,y:y-rowH,width:tableW,height:rowH,color:rowColor});
      [it.desc||'',String(it.qty),'$'+fmt(it.price),'$'+fmt(it.total)].forEach((cell,i)=>{
        const textW=fontReg.widthOfTextAtSize(cell,9);
        const tx=i===0?colX[i]+6:colX[i]+colWidths[i]-textW-6;
        page.drawText(cell,{x:tx,y:y-14,font:fontReg,size:9,color:blackRgb});
      });
      y-=rowH;
    });
    page.drawLine({start:{x:tableLeft,y},end:{x:tableRight,y},thickness:1,color:accentRgb});
    y-=20;
    const totalsLeft=width-240,totalsValX=width-40;
    const drawTotalRow=(label,value,bold=false,big=false,colorVal=null)=>{
      const font=bold?fontBold:fontReg,size=big?13:10,color=colorVal||(bold?blackRgb:grayRgb);
      page.drawText(label,{x:totalsLeft,y,font:fontReg,size,color});
      page.drawText(value,{x:totalsValX-font.widthOfTextAtSize(value,size),y,font,size,color});
      y-=big?20:16;
    };
    drawTotalRow('Subtotal','$'+fmt(d.subtotal));
    if(d.discountAmt>0) drawTotalRow('Discount','-$'+fmt(d.discountAmt),false,false,rgb(0.85,0.2,0.2));
    if(d.taxAmt>0) drawTotalRow(`Tax (${d.taxPct}%)`,'$'+fmt(d.taxAmt));
    if(d.shipping>0) drawTotalRow('Shipping','$'+fmt(d.shipping));
    page.drawLine({start:{x:totalsLeft,y:y+6},end:{x:totalsValX,y:y+6},thickness:1.5,color:accentRgb});
    y-=14;
    drawTotalRow('TOTAL','$'+fmt(d.total),true,true,accentRgb);
    y-=24;
    if(d.notes||d.terms){
      page.drawLine({start:{x:40,y:y+4},end:{x:tableRight,y:y+4},thickness:.5,color:rgb(.9,.9,.9)});
      y-=18;
      const splitText=(text,font,size,maxW)=>{
        const out=[];
        (text||'').split('\n').forEach(para=>{
          let line='';
          para.split(/\s+/).forEach(word=>{
            const test=line?line+' '+word:word;
            if(font.widthOfTextAtSize(test,size)<=maxW){line=test;}
            else{if(line)out.push(line);line=word;}
          });
          if(line) out.push(line);
        });
        return out;
      };
      const notesLines=splitText(d.notes,fontReg,9,width/2-50);
      const termsLines=splitText(d.terms,fontReg,9,width/2-50);
      const secY=y;
      if(d.notes){
        page.drawText('NOTES',{x:40,y:secY,font:fontBold,size:8,color:accentRgb});
        let ny=secY-13;
        notesLines.forEach(line=>{page.drawText(line,{x:40,y:ny,font:fontReg,size:9,color:grayRgb});ny-=12;});
      }
      if(d.terms){
        const tx=d.notes?320:40;
        page.drawText('PAYMENT TERMS',{x:tx,y:secY,font:fontBold,size:8,color:accentRgb});
        let ty=secY-13;
        termsLines.forEach(line=>{page.drawText(line,{x:tx,y:ty,font:fontReg,size:9,color:grayRgb});ty-=12;});
      }
    }
    const pdfBytes=await pdfDoc.save();
    const blob=new Blob([pdfBytes],{type:'application/pdf'});
    const url=URL.createObjectURL(blob);
    const lastName=(d.clientName.trim().split(' ').pop()||'Client').replace(/[^a-zA-Z0-9]/g,'');
    const filename=`${d.invNum.replace(/[^a-zA-Z0-9\-]/g,'')}_${lastName}_${shortDate(d.invDate)}.pdf`;
    const a=document.createElement('a');
    a.href=url; a.download=filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    bumpInvoiceNumber();
    showToast(`PDF downloaded: ${filename}`,'success');
  }catch(err){
    console.error('PDF error:',err);
    showToast('PDF generation failed. Check console.','error');
  }
}

//  Keyboard Shortcuts 
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){
    if(document.getElementById('confirmModal').classList.contains('open')){ closeConfirm(); return; }
    closePreview(); closeCustomerModal();
  }
});

//  Init 
//  Init
document.addEventListener('DOMContentLoaded',async()=>{
  settings={...DEFAULTS};
  invoices=[];
  customers=[];
  nextInvNum=generateInvoiceNumber();

  // Wire the data file layer before anything can mark state dirty.
  DataFile.onLoad=bundle=>{
    applyBundle(bundle);
    showToast(`Loaded ${invoices.length} invoice(s) and ${customers.length} customer(s).`,'success');
  };
  DataFile.collect=collectBundle;
  DataFile.onStatus=renderFileStatus;

  applyTheme();
  populateInvoiceHeader();
  populateSettingsForm();
  addItemRow('',1,0,0);
  recalculate();
  initClientCombo();
  updateHistoryBadge();

  if(!DataFile.supportsFSA){
    document.getElementById('fileBar').classList.add('no-fsa');
  }
  try{ await DataFile.restore(); }catch(e){ /* nothing remembered */ }
  renderFileStatus(DataFile.status());

  window.addEventListener('beforeunload',e=>{
    if(DataFile.dirty){ e.preventDefault(); e.returnValue=''; }
  });
  document.addEventListener('keydown',e=>{
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){ e.preventDefault(); saveDataFile(); }
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='o'){ e.preventDefault(); openDataFile(); }
  });
});

/* ── Data file UI ──────────────────────────────────────── */
function renderFileStatus(st){
  const bar=document.getElementById('fileBar');
  if(!bar) return;
  const nameEl=document.getElementById('fileName');
  const stateEl=document.getElementById('fileState');
  const saveBtn=document.getElementById('fileSaveBtn');
  const reopenBtn=document.getElementById('fileReopenBtn');

  nameEl.textContent=st.name||'No data file';
  nameEl.classList.toggle('muted',!st.name);

  let label, cls='warn';
  if(st.saving){ label='Saving…'; cls='busy'; }
  else if(DataFile.pendingReopen){ label='Click Reopen to unlock this file'; cls='warn'; }
  else if(st.dirty&&st.linked){ label='Unsaved changes'; cls='warn'; }
  else if(st.dirty){ label='Unsaved changes — click Save'; cls='warn'; }
  else if(!st.loaded){ label='Open a data file, or start a new one'; cls='warn'; }
  else if(st.linked){ label='Saved'+(st.lastSaved?' · '+st.lastSaved.toLocaleTimeString():''); cls='ok'; }
  else { label='Loaded from file'; cls='ok'; }
  stateEl.textContent=label;
  stateEl.className='file-state '+cls;

  saveBtn.disabled=st.saving;   // with no file yet, Save starts a new one
  reopenBtn.hidden=!DataFile.pendingReopen;
  bar.classList.toggle('is-dirty',!!st.dirty);
}

async function openDataFile(){
  if(DataFile.dirty&&!(await confirmDiscard())) return;
  try{ await DataFile.pickAndOpen(); }
  catch(err){ console.error(err); showToast('Could not read that file.','error'); }
}
function openDataFileFromInput(event){
  DataFile.openFromInput(event).catch(err=>{
    console.error(err); showToast('Could not read that file.','error');
  });
}
async function newDataFile(){
  if(DataFile.dirty&&!(await confirmDiscard())) return;
  try{
    const ok=await DataFile.createNew();
    if(ok) showToast('Data file created.','success');
  }catch(err){ console.error(err); showToast('Could not create the file.','error'); }
}
async function saveDataFile(){
  if(!DataFile.loaded){ return newDataFile(); }
  try{
    await DataFile.save();
    showToast(DataFile.handle?'Saved to your data file.':'Data file downloaded.','success');
  }catch(err){ console.error(err); showToast('Save failed. Try Save As.','error'); }
}
async function saveDataFileAs(){
  try{
    const ok=await DataFile.saveAs();
    if(ok) showToast('Saved.','success');
  }catch(err){ console.error(err); showToast('Save failed.','error'); }
}
async function reopenDataFile(){
  try{
    const ok=await DataFile.reopenRemembered();
    if(!ok) showToast('Permission not granted.','error');
  }catch(err){ console.error(err); showToast('Could not reopen that file.','error'); }
}
function confirmDiscard(){
  return new Promise(resolve=>{
    showConfirm('Unsaved changes','You have changes that are not written to your data file yet. Continue and lose them?',()=>resolve(true));
    const modal=document.getElementById('confirmModal');
    const watch=setInterval(()=>{
      if(!modal.classList.contains('open')){ clearInterval(watch); resolve(false); }
    },200);
  });
}

// ── Saved Customers ───────────────────────────────────────
const CUSTOMER_FIELDS=[
  ['name','clientName'],['company','clientCompany'],['address','clientAddress'],
  ['email','clientEmail'],['phone','clientPhone'],
];
function normName(s){ return String(s||'').trim().replace(/\s+/g,' ').toLowerCase(); }
function persistCustomers(){ DataFile.markDirty(); }
function sortedCustomers(){
  return [...customers].sort((a,b)=>(a.name||'').localeCompare(b.name||'',undefined,{sensitivity:'base'}));
}
function findCustomerByName(name){
  const n=normName(name);
  return n?customers.find(c=>normName(c.name)===n):undefined;
}
function customerFromInvoice(inv){
  return {name:(inv.clientName||'').trim(),company:inv.clientCompany||'',address:inv.clientAddress||'',
          email:inv.clientEmail||'',phone:inv.clientPhone||''};
}
// Adds a customer for every client name in history that isn't saved yet (newest invoice wins).
function addCustomersFromInvoices(){
  const newestFirst=[...invoices].sort((a,b)=>String(b.savedAt||'').localeCompare(String(a.savedAt||'')));
  let added=0;
  newestFirst.forEach(inv=>{
    if(!inv.clientName||findCustomerByName(inv.clientName)) return;
    const now=new Date().toISOString();
    customers.push({id:generateUID(),...customerFromInvoice(inv),createdAt:now,updatedAt:now});
    added++;
  });
  persistCustomers();
  return added;
}
// On invoice save: add brand-new customers, and only fill blank fields on existing ones.
function rememberCustomerFromInvoice(d){
  if(!d.clientName) return;
  const data=customerFromInvoice(d);
  const existing=findCustomerByName(d.clientName);
  if(existing){
    let changed=false;
    ['company','address','email','phone'].forEach(k=>{ if(!existing[k]&&data[k]){existing[k]=data[k];changed=true;} });
    if(changed){ existing.updatedAt=new Date().toISOString(); persistCustomers(); }
    document.getElementById('clientName').dataset.customerId=existing.id;
  } else {
    const now=new Date().toISOString();
    const c={id:generateUID(),...data,createdAt:now,updatedAt:now};
    customers.push(c);
    persistCustomers();
    document.getElementById('clientName').dataset.customerId=c.id;
    showToast(`${c.name} added to Customers.`,'info');
  }
  updateHistoryBadge();
  updateSaveCustomerBtn();
}

// ── Bill To form <-> customer ──
function readFormCustomer(){
  const o={};
  CUSTOMER_FIELDS.forEach(([k,id])=>{ o[k]=document.getElementById(id).value.trim(); });
  return o;
}
function fillFormFromCustomer(c){
  CUSTOMER_FIELDS.forEach(([k,id])=>{ document.getElementById(id).value=c[k]||''; });
  document.getElementById('clientName').dataset.customerId=c.id;
}
function matchFormCustomer(){
  const input=document.getElementById('clientName');
  const linked=customers.find(c=>c.id===input.dataset.customerId);
  if(linked&&normName(linked.name)===normName(input.value)) return linked;
  return findCustomerByName(input.value);
}
function linkFormToCustomer(){
  const input=document.getElementById('clientName');
  const c=findCustomerByName(input.value);
  if(c) input.dataset.customerId=c.id; else delete input.dataset.customerId;
  updateSaveCustomerBtn();
}
function updateSaveCustomerBtn(){
  const btn=document.getElementById('saveCustomerBtn');
  const txt=document.getElementById('saveCustomerBtnText');
  if(!btn||!txt) return;
  const form=readFormCustomer();
  if(!form.name){ btn.disabled=true; txt.textContent='Save Customer'; return; }
  const c=matchFormCustomer();
  if(!c){ btn.disabled=false; txt.textContent='Save Customer'; return; }
  const same=CUSTOMER_FIELDS.every(([k])=>(c[k]||'')===form[k]);
  btn.disabled=same;
  txt.textContent=same?'Customer Saved':'Update Customer';
}
function saveCustomerFromForm(){
  const form=readFormCustomer();
  if(!form.name){ showToast('Enter a client name first.','error'); document.getElementById('clientName').focus(); return; }
  const now=new Date().toISOString();
  const c=matchFormCustomer();
  if(c){
    Object.assign(c,form,{updatedAt:now});
    document.getElementById('clientName').dataset.customerId=c.id;
    showToast(`Updated ${c.name}.`,'success');
  } else {
    const nc={id:generateUID(),...form,createdAt:now,updatedAt:now};
    customers.push(nc);
    document.getElementById('clientName').dataset.customerId=nc.id;
    showToast(`${nc.name} saved to Customers.`,'success');
  }
  persistCustomers();
  updateHistoryBadge();
  updateSaveCustomerBtn();
}

// ── Client Name dropdown (combobox) ──
let comboMatches=[], comboIndex=-1;
function highlightMatch(text,q){
  const t=String(text||'');
  if(!q) return esc(t);
  const i=t.toLowerCase().indexOf(q);
  if(i<0) return esc(t);
  return esc(t.slice(0,i))+'<mark>'+esc(t.slice(i,i+q.length))+'</mark>'+esc(t.slice(i+q.length));
}
function renderClientDropdown(showAll){
  const input=document.getElementById('clientName');
  const list=document.getElementById('clientDropdown');
  const q=showAll?'':normName(input.value);
  comboMatches=sortedCustomers().filter(c=>!q||[c.name,c.company,c.email,c.phone].some(v=>normName(v).includes(q)));
  // Hide when the only match is the customer already filled in.
  const onlySelf=comboMatches.length===1&&comboMatches[0].id===input.dataset.customerId&&normName(comboMatches[0].name)===q;
  if(!comboMatches.length||(!showAll&&onlySelf)){ closeClientDropdown(); return; }
  comboIndex=-1;
  list.innerHTML=`<li class="combo-header" role="presentation">Saved customers</li>`+comboMatches.map((c,i)=>{
    const sub=[c.company,c.email||c.phone].filter(Boolean).join(' · ');
    return `<li role="option" id="comboOpt${i}" class="combo-option" aria-selected="false"
      onmousedown="event.preventDefault();pickCustomer('${safeId(c.id)}')" onmousemove="setComboIndex(${i},false)">
      <span class="combo-name">${highlightMatch(c.name,q)}</span>${sub?`<span class="combo-sub">${esc(sub)}</span>`:''}</li>`;
  }).join('');
  list.classList.add('open');
  input.setAttribute('aria-expanded','true');
}
function closeClientDropdown(){
  const list=document.getElementById('clientDropdown');
  const input=document.getElementById('clientName');
  if(list) list.classList.remove('open');
  if(input){ input.setAttribute('aria-expanded','false'); input.removeAttribute('aria-activedescendant'); }
  comboIndex=-1;
}
function toggleClientDropdown(){
  const input=document.getElementById('clientName');
  const list=document.getElementById('clientDropdown');
  if(list.classList.contains('open')){ closeClientDropdown(); return; }
  if(document.activeElement!==input) input.focus();
  if(!customers.length){ showToast('No saved customers yet. Type a name to add one.','info'); return; }
  renderClientDropdown(true);
}
function setComboIndex(i,scroll=true){
  const list=document.getElementById('clientDropdown');
  const opts=list.querySelectorAll('.combo-option');
  if(!opts.length) return;
  comboIndex=(i+opts.length)%opts.length;
  opts.forEach((o,k)=>{ o.classList.toggle('active',k===comboIndex); o.setAttribute('aria-selected',k===comboIndex?'true':'false'); });
  document.getElementById('clientName').setAttribute('aria-activedescendant','comboOpt'+comboIndex);
  if(scroll) opts[comboIndex].scrollIntoView({block:'nearest'});
}
function pickCustomer(id){
  const c=customers.find(x=>x.id===id);
  if(!c) return;
  fillFormFromCustomer(c);
  closeClientDropdown();
  updateSaveCustomerBtn();
}
function initClientCombo(){
  const input=document.getElementById('clientName');
  if(!input) return;
  input.addEventListener('input',()=>{
    const linked=customers.find(c=>c.id===input.dataset.customerId);
    if(linked&&normName(linked.name)!==normName(input.value)) delete input.dataset.customerId;
    if(input.value.trim()) renderClientDropdown(false);
    else if(customers.length) renderClientDropdown(true);
    else closeClientDropdown();
    updateSaveCustomerBtn();
  });
  input.addEventListener('focus',()=>{ if(!input.value.trim()&&customers.length) renderClientDropdown(true); });
  input.addEventListener('blur',()=>{
    closeClientDropdown();
    // Typed a saved customer's full name into an otherwise empty Bill To: fill it in.
    const c=findCustomerByName(input.value);
    const othersEmpty=CUSTOMER_FIELDS.slice(1).every(([,id])=>!document.getElementById(id).value.trim());
    if(c&&othersEmpty&&input.dataset.customerId!==c.id) fillFormFromCustomer(c);
    updateSaveCustomerBtn();
  });
  input.addEventListener('keydown',e=>{
    const open=document.getElementById('clientDropdown').classList.contains('open');
    if(e.key==='ArrowDown'){
      e.preventDefault();
      if(!open){ if(customers.length){ renderClientDropdown(!input.value.trim()); setComboIndex(0); } }
      else setComboIndex(comboIndex+1);
    }
    else if(e.key==='ArrowUp'){ if(open){ e.preventDefault(); setComboIndex(comboIndex-1); } }
    else if(e.key==='Enter'){ if(open&&comboIndex>=0){ e.preventDefault(); pickCustomer(comboMatches[comboIndex].id); } }
    else if(e.key==='Escape'){ if(open){ e.preventDefault(); e.stopPropagation(); closeClientDropdown(); } }
    else if(e.key==='Tab'){ closeClientDropdown(); }
  });
  CUSTOMER_FIELDS.slice(1).forEach(([,id])=>document.getElementById(id).addEventListener('input',updateSaveCustomerBtn));
  updateSaveCustomerBtn();
}

// ── Customers view ──
function customerInvoiceCount(c){
  const n=normName(c.name);
  return invoices.filter(inv=>normName(inv.clientName)===n).length;
}
function renderCustomersView(){
  const container=document.getElementById('customersContainer');
  if(!container) return;
  const q=normName(document.getElementById('customerSearch')?.value);
  const list=sortedCustomers().filter(c=>!q||[c.name,c.company,c.email,c.phone,c.address].some(v=>normName(v).includes(q)));
  if(list.length===0){
    container.innerHTML=`<div class="history-empty"><svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#d1d5db" stroke-width="1.5"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
      <p>${customers.length?'No customers match your search.':'No saved customers yet.'}</p>
      <span>${customers.length?'Try a different name, email or phone.':'Click Add Customer, or save an invoice and its client is added automatically.'}</span></div>`;
    return;
  }
  const rows=list.map(c=>{
    const count=customerInvoiceCount(c);
    return `<tr>
      <td data-label="Customer"><span class="cust-name">${esc(c.name)}</span>${c.company?`<span class="cust-sub">${esc(c.company)}</span>`:''}</td>
      <td data-label="Contact">${c.email?esc(c.email):'<span class="cust-muted">–</span>'}${c.phone?`<span class="cust-sub">${esc(c.phone)}</span>`:''}</td>
      <td data-label="Address">${c.address?esc(c.address):'<span class="cust-muted">–</span>'}</td>
      <td data-label="Invoices">${count}</td>
      <td class="hist-actions">
        <button class="btn btn-secondary btn-sm" onclick="openCustomerModal('${safeId(c.id)}')" title="Edit customer">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          Edit
        </button>
        <button class="btn btn-outline btn-sm" onclick="useCustomerOnInvoice('${safeId(c.id)}')" title="Fill Bill To on the invoice form">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
          Use on Invoice
        </button>
        <button class="btn btn-danger btn-sm" onclick="deleteCustomer('${safeId(c.id)}')" title="Delete customer">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>
        </button>
      </td>
    </tr>`;
  }).join('');
  container.innerHTML=`
    <div class="table-wrap">
      <table class="history-table">
        <thead><tr><th>Customer</th><th>Contact</th><th>Address</th><th>Invoices</th><th>Actions</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <div class="history-footer">Showing ${list.length} of ${customers.length} customers</div>`;
}
function useCustomerOnInvoice(id){
  const c=customers.find(x=>x.id===id);
  if(!c) return;
  showView('invoice');
  fillFormFromCustomer(c);
  updateSaveCustomerBtn();
  showToast(`Bill To filled in for ${c.name}.`,'success');
}
function deleteCustomer(id){
  const c=customers.find(x=>x.id===id);
  if(!c) return;
  showConfirm('Delete Customer',`Remove ${c.name} from saved customers? Existing invoices are not changed.`,()=>{
    customers=customers.filter(x=>x.id!==id);
    persistCustomers();
    const input=document.getElementById('clientName');
    if(input.dataset.customerId===id) delete input.dataset.customerId;
    updateHistoryBadge();
    renderCustomersView();
    updateSaveCustomerBtn();
    showToast('Customer deleted.','info');
  });
}

// ── Customer edit modal ──
let editingCustomerId=null;
function openCustomerModal(id){
  const c=id?customers.find(x=>x.id===id):null;
  editingCustomerId=c?c.id:null;
  document.getElementById('customerModalTitle').textContent=c?'Edit Customer':'Add Customer';
  CUSTOMER_FIELDS.forEach(([k])=>{ document.getElementById('cm_'+k).value=c?(c[k]||''):''; });
  const count=c?customerInvoiceCount(c):0;
  document.getElementById('customerModalNote').textContent=c&&count
    ?`Changes apply to new invoices. ${count===1?'The 1 saved invoice for this customer keeps its':`The ${count} saved invoices for this customer keep their`} original details.`:'';
  document.getElementById('customerModal').classList.add('open');
  document.body.style.overflow='hidden';
  setTimeout(()=>document.getElementById('cm_name').focus(),30);
}
function closeCustomerModal(){
  const m=document.getElementById('customerModal');
  if(!m||!m.classList.contains('open')) return;
  m.classList.remove('open');
  document.body.style.overflow='';
  editingCustomerId=null;
}
function closeCustomerModalOnBg(e){ if(e.target===document.getElementById('customerModal')) closeCustomerModal(); }
function saveCustomerModal(){
  const data={};
  CUSTOMER_FIELDS.forEach(([k])=>{ data[k]=document.getElementById('cm_'+k).value.trim(); });
  data.name=data.name.replace(/\s+/g,' ');
  if(!data.name){ showToast('Client name is required.','error'); document.getElementById('cm_name').focus(); return; }
  const dup=customers.find(c=>normName(c.name)===normName(data.name)&&c.id!==editingCustomerId);
  if(dup){ showToast(`A customer named ${dup.name} already exists.`,'error'); document.getElementById('cm_name').focus(); return; }
  const now=new Date().toISOString();
  const wasEdit=!!editingCustomerId;
  let c;
  if(wasEdit){
    c=customers.find(x=>x.id===editingCustomerId);
    Object.assign(c,data,{updatedAt:now});
  } else {
    c={id:generateUID(),...data,createdAt:now,updatedAt:now};
    customers.push(c);
  }
  persistCustomers();
  // If the invoice form is currently using this customer, refresh its Bill To.
  const input=document.getElementById('clientName');
  if(input.dataset.customerId===c.id) fillFormFromCustomer(c);
  closeCustomerModal();
  updateHistoryBadge();
  renderCustomersView();
  updateSaveCustomerBtn();
  showToast(wasEdit?`Updated ${c.name}.`:`${c.name} added to Customers.`,'success');
}
