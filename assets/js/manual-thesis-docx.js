/* OcuEd Manual Thesis DOCX export — dependency-free OOXML package writer.
 * Exports the assembled, admin-visible FOT as an editable Word document.
 * Text, headings, paragraphs and tables are native Word content. Images are
 * represented by explicit placeholders until binary media embedding is added.
 */
(() => {
  'use strict';
  const buttonId = 'manualThesisDocxExport';
  const encoder = new TextEncoder();
  const xml = value => String(value ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
  const crcTable = (() => {
    const table = new Uint32Array(256);
    for (let n=0;n<256;n++) { let c=n; for(let k=0;k<8;k++) c=(c&1)?(0xedb88320^(c>>>1)):(c>>>1); table[n]=c>>>0; }
    return table;
  })();
  const crc32 = bytes => { let c=0xffffffff; for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8); return (c^0xffffffff)>>>0; };
  const u16 = n => [n&255,(n>>>8)&255];
  const u32 = n => [n&255,(n>>>8)&255,(n>>>16)&255,(n>>>24)&255];
  function zipStore(files) {
    const local=[], central=[]; let offset=0;
    for (const [name, content] of Object.entries(files)) {
      const nameBytes=encoder.encode(name), data=encoder.encode(content), crc=crc32(data);
      const localHeader=[...u32(0x04034b50),...u16(20),...u16(0),...u16(0),...u16(0),...u16(0),...u32(crc),...u32(data.length),...u32(data.length),...u16(nameBytes.length),...u16(0)];
      local.push(new Uint8Array([...localHeader,...nameBytes]),data);
      const centralHeader=[...u32(0x02014b50),...u16(20),...u16(20),...u16(0),...u16(0),...u16(0),...u16(0),...u32(crc),...u32(data.length),...u32(data.length),...u16(nameBytes.length),...u16(0),...u16(0),...u16(0),...u16(0),...u32(0),...u32(offset)];
      central.push(new Uint8Array([...centralHeader,...nameBytes]));
      offset += localHeader.length+nameBytes.length+data.length;
    }
    const centralSize=central.reduce((n,a)=>n+a.length,0), count=central.length;
    const end=new Uint8Array([...u32(0x06054b50),...u16(0),...u16(0),...u16(count),...u16(count),...u32(centralSize),...u32(offset),...u16(0)]);
    return new Blob([...local,...central,end],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
  }
  const run = text => '<w:r><w:t xml:space="preserve">'+xml(text)+'</w:t></w:r>';
  function paragraph(text, style) {
    return '<w:p>'+(style?'<w:pPr><w:pStyle w:val="'+style+'"/></w:pPr>':'')+run(text)+'</w:p>';
  }
  function nodeXml(node) {
    if (node.nodeType===Node.TEXT_NODE) {
      const value=node.nodeValue.replace(/\s+/g,' ').trim();
      return value ? run(value) : '';
    }
    if (node.nodeType!==Node.ELEMENT_NODE) return '';
    const tag=node.tagName.toLowerCase();
    if (tag==='script'||tag==='style'||tag==='button') return '';
    if (tag==='img') return paragraph('[Image: '+(node.getAttribute('alt')||'figure')+' — image embedding is not yet supported in DOCX export.]');
    if (tag==='br') return '<w:r><w:br/></w:r>';
    if (tag==='table') {
      const rows=[...node.querySelectorAll(':scope > thead > tr, :scope > tbody > tr, :scope > tr')];
      const tableRows=rows.map(tr=>'<w:tr>'+[...tr.children].map(cell=>'<w:tc><w:tcPr><w:tcW w:w="2400" w:type="dxa"/></w:tcPr>'+paragraph(cell.innerText||cell.textContent)+'</w:tc>').join('')+'</w:tr>').join('');
      return '<w:tbl><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4"/><w:left w:val="single" w:sz="4"/><w:bottom w:val="single" w:sz="4"/><w:right w:val="single" w:sz="4"/><w:insideH w:val="single" w:sz="4"/><w:insideV w:val="single" w:sz="4"/></w:tblBorders></w:tblPr>'+tableRows+'</w:tbl>';
    }
    const children=[...node.childNodes].map(nodeXml).join('');
    if (/^h[1-3]$/.test(tag)) return '<w:p><w:pPr><w:pStyle w:val="Heading'+tag.slice(1)+'"/></w:pPr>'+run(node.innerText||node.textContent)+'</w:p>';
    if (tag==='li') return '<w:p><w:pPr><w:pStyle w:val="ListParagraph"/></w:pPr>'+run('• '+(node.innerText||node.textContent))+'</w:p>';
    if (['p','figcaption','caption','blockquote'].includes(tag)) return '<w:p>'+children+'</w:p>';\n    if (['div','section','header','footer'].includes(tag)) return children || (node.innerText?paragraph(node.innerText):'');
    if (tag==='strong'||tag==='b'||tag==='em'||tag==='i'||tag==='span') return children || run(node.textContent);
    return children;
  }
  function buildDocument(host) {
    const content=[...host.children].map(nodeXml).join('') || paragraph('No assembled thesis content.');
    const sect='<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="2160" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>';
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+content+sect+'</w:body></w:document>';
  }
  function exportDocx() {
    const host=document.getElementById('manualThesisFotDocument');
    if (!host || host.hidden || !host.innerHTML.trim()) {
      const status=document.getElementById('manualThesisFotStatus');
      if(status){status.className='status-msg error';status.textContent='Assemble the thesis first, then export the DOCX.';}
      return;
    }
    const title=host.querySelector('.manual-thesis-fot-cover h1')?.textContent?.trim()||'OcuEd Thesis';
    const files={
      '[Content_Types].xml':'<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
      '_rels/.rels':'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
      'word/_rels/document.xml.rels':'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>',
      'word/document.xml':buildDocument(host),
      'word/styles.xml':'<?xml version="1.0" encoding="UTF-8"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/><w:sz w:val="24"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:line="480" w:lineRule="auto" w:after="0"/><w:jc w:val="both"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="28"/></w:rPr><w:pPr><w:jc w:val="center"/><w:keepNext/></w:pPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:rPr><w:b/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/></w:style></w:styles>',
      'docProps/core.xml':'<?xml version="1.0" encoding="UTF-8"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>'+xml(title)+'</dc:title><dc:creator>OcuEd</dc:creator></cp:coreProperties>'
    };
    const blob=zipStore(files), url=URL.createObjectURL(blob), a=document.createElement('a');
    a.href=url; a.download=(title.replace(/[^a-z0-9]+/gi,'_').replace(/^_|_$/g,'')||'OcuEd_Thesis')+'.docx';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),30000);
    const status=document.getElementById('manualThesisFotStatus');
    if(status){status.className='status-msg success';status.textContent='Editable DOCX exported. Text, headings and tables are editable; image files are represented by placeholders and should be inserted manually before submission.';}
  }
  function install() {
    const button=document.getElementById(buttonId);
    if(button && !button.dataset.bound){button.dataset.bound='1';button.addEventListener('click',exportDocx);}
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install,{once:true});else install();
  document.addEventListener('click',event=>{if(event.target?.id==='manualThesisAssembleFot')setTimeout(install,0);});
})();