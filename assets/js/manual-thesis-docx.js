/* OcuEd Manual Thesis DOCX export — dependency-free OOXML package writer.
 * Exports the assembled, admin-visible FOT as an editable Word document.
 * Text, headings, paragraphs, tables and authorized project images are native Word content.
 * Images are fetched from the short-lived private signed URLs already present in the assembled FOT.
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
      const nameBytes=encoder.encode(name), data=content instanceof Uint8Array ? content : encoder.encode(content), crc=crc32(data);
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
  const run = (text, style={}) => {
    // Blanks still to be filled, written as [data needed: …], are highlighted in yellow.
    return String(text??'').split(/(\[data needed[^\]]*\])/i).filter((part,i,all)=>part||all.length===1).map(part=>{
      const props=[style.font?'<w:rFonts w:ascii="'+style.font+'" w:hAnsi="'+style.font+'" w:cs="'+style.font+'"/>':'',style.bold?'<w:b/>':'',style.italic?'<w:i/>':'',style.size?'<w:sz w:val="'+style.size+'"/><w:szCs w:val="'+style.size+'"/>':'',/^\[data needed/i.test(part)?'<w:highlight w:val="yellow"/>':'',style.underline?'<w:u w:val="single"/>':'',style.vert?'<w:vertAlign w:val="'+style.vert+'"/>':''].filter(Boolean).join('');
      return '<w:r>'+(props?'<w:rPr>'+props+'</w:rPr>':'')+'<w:t xml:space="preserve">'+xml(part)+'</w:t></w:r>';
    }).join('');
  };
  function paragraph(text, style) {
    return '<w:p>'+(style?'<w:pPr><w:pStyle w:val="'+style+'"/></w:pPr>':'')+run(text)+'</w:p>';
  }
  // Space between the margins, in twentieths of a point.
  const textWidth = () => {
    const L=(typeof window!=='undefined'&&typeof window.OcuEdThesisLayout==='function'&&window.OcuEdThesisLayout())||null;
    return L?L.widthTwips-Math.round((Number(L.left)+Number(L.right))*1440):8640;
  };
  const imageDrawing = image => {
    const maxW=Math.min(6*96,textWidth()/15),maxH=7.5*96,scale=Math.min(maxW/image.width,maxH/image.height,1);
    const cx=Math.max(1,Math.round(image.width*scale*9525)),cy=Math.max(1,Math.round(image.height*scale*9525));
    const name=xml(image.path.split('/').pop()),alt=xml(image.alt||'Thesis figure');
    return '<w:p><w:pPr><w:keepNext/><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="'+cx+'" cy="'+cy+'"/><wp:docPr id="'+image.id+'" name="'+name+'" descr="'+alt+'"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="'+image.id+'" name="'+name+'" descr="'+alt+'"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="'+image.relId+'"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="'+cx+'" cy="'+cy+'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';
  };
  function nodeXml(node, imageMap, style={}) {
    if (node.nodeType===Node.TEXT_NODE) {
      // Keep boundary spaces around inline emphasis/formatting nodes; trimming each
      // text node independently can concatenate words in the exported Word file.
      const raw=node.nodeValue||'';
      if (!raw.trim()) return '';
      return run(raw.replace(/\s+/g,' '),style);
    }
    if (node.nodeType!==Node.ELEMENT_NODE) return '';
    const tag=node.tagName.toLowerCase();
    if (tag==='script'||tag==='style'||tag==='button') return '';
    if (tag==='img') { const image=imageMap.get(node); return image ? imageDrawing(image) : paragraph('[Image unavailable for DOCX export: '+(node.getAttribute('alt')||'figure')+']'); }
    if (tag==='br') return '<w:r><w:br/></w:r>';
    if (tag==='table') {
      // Columns share the space between the margins, so wide tables stay on the page.
      const COL=Math.min(2400,Math.floor(textWidth()/Math.max(1,...[...node.querySelectorAll('tr')].map(tr=>[...tr.children].reduce((n,c)=>n+Math.max(1,Number(c.colSpan||1)),0)))));
      const caption=node.querySelector(':scope > caption');
      const captionXml=caption ? paragraph(caption.innerText||caption.textContent,'Caption') : '';
      const rows=[...node.querySelectorAll(':scope > thead > tr, :scope > tbody > tr, :scope > tfoot > tr, :scope > tr')];
      const activeMerges=new Map();
      let gridColumns=0;
      const tableRows=rows.map(tr=>{
        const cells=[];let column=0,cellIndex=0;
        const cellXml=(cell,merge={})=>{
          const cellParts=[];let inlineRuns='';
          const flushInline=()=>{if(inlineRuns){cellParts.push('<w:p>'+inlineRuns+'</w:p>');inlineRuns='';}};
          [...(cell?.childNodes||[])].forEach(child=>{
            const inline=child.nodeType===Node.TEXT_NODE || (child.nodeType===Node.ELEMENT_NODE && ['strong','b','em','i','u','span','br','a','sup','sub'].includes(child.tagName.toLowerCase()));
            if(inline) inlineRuns+=nodeXml(child,imageMap,style);
            else {flushInline();cellParts.push(nodeXml(child,imageMap,style));}
          });
          flushInline();
          const cellContent=cellParts.join('') || (cell?paragraph(cell.innerText||cell.textContent):paragraph(''));
          const span=Math.max(1,Number(merge.colSpan||cell?.colSpan||1));
          const gridSpan=span>1?'<w:gridSpan w:val="'+span+'"/>':'';
          const vMerge=merge.continuation?'<w:vMerge w:val="continue"/>':merge.restart?'<w:vMerge w:val="restart"/>':'';
          const header=cell?.tagName==='TH'&&!merge.continuation;
          const tcPr='<w:tcPr><w:tcW w:w="'+(COL*span)+'" w:type="dxa"/>'+gridSpan+vMerge+(header?'<w:shd w:val="clear" w:color="auto" w:fill="E8EEF3"/>':'')+'</w:tcPr>';
          return '<w:tc>'+tcPr+cellContent+'</w:tc>';
        };
        while(column<64){
          const active=activeMerges.get(column);
          if(active){
            cells.push(cellXml(null,{continuation:true,colSpan:active.span}));
            for(let offset=0;offset<active.span;offset++){
              const entry=activeMerges.get(column+offset);
              if(entry){if(entry.remaining<=1)activeMerges.delete(column+offset);else activeMerges.set(column+offset,{...entry,remaining:entry.remaining-1});}
            }
            column+=active.span;continue;
          }
          const cell=tr.children[cellIndex++];
          if(!cell)break;
          const colSpan=Math.max(1,Number(cell.colSpan||1)),rowSpan=Math.max(1,Number(cell.rowSpan||1));
          cells.push(cellXml(cell,{colSpan,restart:rowSpan>1}));
          if(rowSpan>1)for(let offset=0;offset<colSpan;offset++)activeMerges.set(column+offset,{start:column,span:colSpan,remaining:rowSpan-1});
          column+=colSpan;
        }
        gridColumns=Math.max(gridColumns,column);
        return '<w:tr>'+cells.join('')+'</w:tr>';
      }).join('');
      return captionXml+'<w:tbl><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4"/><w:left w:val="single" w:sz="4"/><w:bottom w:val="single" w:sz="4"/><w:right w:val="single" w:sz="4"/><w:insideH w:val="single" w:sz="4"/><w:insideV w:val="single" w:sz="4"/></w:tblBorders></w:tblPr>'+
        // Word's schema requires a table grid; one column per grid position, matching the cell widths.
        '<w:tblGrid>'+Array.from({length:Math.max(1,gridColumns)},()=>'<w:gridCol w:w="'+COL+'"/>').join('')+'</w:tblGrid>'+tableRows+'</w:tbl>';
    }
    const nextStyle={...style,bold:style.bold||tag==='strong'||tag==='b',italic:style.italic||tag==='em'||tag==='i',underline:style.underline||tag==='u',vert:tag==='sup'?'superscript':tag==='sub'?'subscript':style.vert};
    // Font and size chosen for part of the text in the chapter editor.
    const css=node.getAttribute?.('style')||'',size=css.match(/font-size:\s*(\d+(?:\.\d)?)pt/i),font=css.match(/font-family:\s*["']?([A-Za-z ]{2,40})/i);
    if(size)nextStyle.size=Math.round(Number(size[1])*2);
    if(font)nextStyle.font=font[1].trim();
    const align=css.match(/text-align:\s*(left|center|right|justify)/i),jc=align?'<w:jc w:val="'+(align[1].toLowerCase()==='justify'?'both':align[1].toLowerCase())+'"/>':'';
    const children=[...node.childNodes].map(child=>nodeXml(child,imageMap,nextStyle)).join('');
    const sectionBreak=frontSection&&tag==='section'&&node.classList.contains('manual-thesis-fot-chapter')&&!/^\s*abstract\s*$/i.test(node.querySelector('h1')?.textContent||'')?frontSection:'';
    if(sectionBreak)frontSection='';
    const pageBreak=sectionBreak?'<w:p><w:pPr>'+sectionBreak+'</w:pPr></w:p>':['manual-thesis-fot-toc','manual-thesis-fot-list','manual-thesis-fot-chapter','manual-thesis-fot-front'].some(name=>node.classList.contains(name)) ? '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' : '';
    if (/^h[1-3]$/.test(tag)) return '<w:p><w:pPr><w:pStyle w:val="Heading'+tag.slice(1)+'"/>'+jc+'</w:pPr>'+(children||run(node.innerText||node.textContent))+'</w:p>';
    if (tag==='li') {
      const list=node.parentElement;
      const ordered=list?.tagName?.toLowerCase()==='ol';
      const itemNumber=ordered?[...list.children].filter(child=>child.tagName==='LI').indexOf(node)+1:0;
      const marker=ordered?(itemNumber+'. '):'• ';
      const bookmarkId=Number(node.dataset.manualBookmarkId||0);
      const pageRef=bookmarkId>0?'<w:r><w:tab/></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGEREF _TocChapter'+bookmarkId+' \\h </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>':'';
      return '<w:p><w:pPr><w:pStyle w:val="ListParagraph"/>'+(bookmarkId>0?'<w:tabs><w:tab w:val="right" w:pos="'+((typeof window!=='undefined'&&window.OcuEdThesisLayout?.())?textWidth():9360)+'"/></w:tabs>':'')+'</w:pPr>'+(/<w:rPr>/.test(children)&&!/<w:(p|tbl)[ >]/.test(children)?run(marker)+children:run(marker+(node.innerText||node.textContent)))+pageRef+'</w:p>';
    }
    if (tag==='figcaption') return '<w:p><w:pPr><w:pStyle w:val="Caption"/></w:pPr>'+children+'</w:p>';
    if (['p','caption','blockquote'].includes(tag)) return '<w:p>'+(jc?'<w:pPr>'+jc+'</w:pPr>':'')+children+'</w:p>';
    if (['div','section','header','footer','nav'].includes(tag)) {
      const bookmarkId=tag==='section'&&node.classList.contains('manual-thesis-fot-chapter')?Number(node.dataset.manualBookmarkId||0):0;
      const bookmarkStart=bookmarkId>0?'<w:bookmarkStart w:id="'+bookmarkId+'" w:name="_TocChapter'+bookmarkId+'"/>':'';
      const bookmarkEnd=bookmarkId>0?'<w:bookmarkEnd w:id="'+bookmarkId+'"/>':'';
      return pageBreak+bookmarkStart+(children || (node.innerText?paragraph(node.innerText):''))+bookmarkEnd;
    }
    if (tag==='strong'||tag==='b'||tag==='em'||tag==='i'||tag==='u'||tag==='span') return children || run(node.textContent,nextStyle);
    return children;
  }
  // RGUHS layout: the front pages are their own Word section, with a blue double border and Roman page numbers;
  // the chapters then start again at page 1. Set while a document is being built, used once.
  let frontSection='';
  function pageSetup(L) {
    const tw=inch=>Math.round(Number(inch)*1440);
    return '<w:footerReference w:type="default" r:id="rIdFooter1"/>'+(L?'<w:pgSz w:w="'+L.widthTwips+'" w:h="'+L.heightTwips+'"/><w:pgMar w:top="'+tw(L.top)+'" w:right="'+tw(L.right)+'" w:bottom="'+tw(L.bottom)+'" w:left="'+tw(L.left)+'" w:header="720" w:footer="720" w:gutter="0"/>':'');
  }
  function buildDocument(host, imageMap) {
    const rules=(typeof window!=='undefined'&&typeof window.OcuEdThesisRules==='function'&&window.OcuEdThesisRules())||null;
    const layout=(typeof window!=='undefined'&&typeof window.OcuEdThesisLayout==='function'&&window.OcuEdThesisLayout())||null;
    const hasFront=!!(rules&&(rules.border===undefined?rules.preset==='rguhs':rules.border)&&layout&&host.querySelector?.('.manual-thesis-fot-front'));
    const edge=name=>'<w:'+name+' w:val="double" w:sz="12" w:space="12" w:color="4F81BD"/>';
    frontSection=hasFront?'<w:sectPr>'+pageSetup(layout)+'<w:pgBorders w:offsetFrom="text">'+['top','left','bottom','right'].map(edge).join('')+'</w:pgBorders><w:pgNumType w:fmt="upperRoman" w:start="1"/></w:sectPr>':'';
    const content=[...host.children].map(node=>nodeXml(node,imageMap)).join('') || paragraph('No assembled thesis content.');
    // University rules (Thesis Studio, assets/js/thesis-studio.js) set the page; without rules the OcuEd defaults stay.
    const L=(typeof window!=='undefined'&&typeof window.OcuEdThesisLayout==='function'&&window.OcuEdThesisLayout())||null;
    const tw=inch=>Math.round(Number(inch)*1440);
    const sect=L
      ? '<w:sectPr><w:footerReference w:type="default" r:id="rIdFooter1"/><w:pgSz w:w="'+L.widthTwips+'" w:h="'+L.heightTwips+'"/><w:pgMar w:top="'+tw(L.top)+'" w:right="'+tw(L.right)+'" w:bottom="'+tw(L.bottom)+'" w:left="'+tw(L.left)+'" w:header="720" w:footer="720" w:gutter="0"/>'+(hasFront&&!frontSection?'<w:pgNumType w:start="1"/>':'')+'</w:sectPr>'
      : '<w:sectPr><w:footerReference w:type="default" r:id="rIdFooter1"/><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="2160" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>';
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>'+content+sect+'</w:body></w:document>';
  }
  async function prepareImages(host) {
    const map=new Map(), files={}, relationships=[];
    const images=[...host.querySelectorAll('img')];
    for(let i=0;i<images.length;i++) {
      const img=images[i], src=img.currentSrc||img.src;
      if(!src) continue;
      try {
        const response=await fetch(src,{mode:'cors',credentials:'omit'});
        if(!response.ok) throw new Error('Image request failed ('+response.status+').');
        const sourceBlob=await response.blob();
        if(sourceBlob.size>20*1024*1024) throw new Error('Image exceeds 20 MB.');
        const bitmap=await createImageBitmap(sourceBlob);
        const canvas=document.createElement('canvas');
        canvas.width=bitmap.width;canvas.height=bitmap.height;
        const ctx=canvas.getContext('2d');
        if(!ctx) throw new Error('Image conversion is unavailable.');
        ctx.drawImage(bitmap,0,0);bitmap.close?.();
        const png=await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('PNG conversion failed.')),'image/png'));
        const bytes=new Uint8Array(await png.arrayBuffer()),id=i+1,path='word/media/image'+id+'.png',relId='rIdImage'+id;
        const image={id,path,relId,bytes,width:canvas.width,height:canvas.height,alt:img.alt||'Thesis figure'};
        map.set(img,image);files[path]=bytes;
        relationships.push('<Relationship Id="'+relId+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image'+id+'.png"/>');
      } catch(error) {
        map.set(img,null);
        console.warn('OcuEd DOCX image omitted:',error);
      }
    }
    return {map,files,relationships,embedded:relationships.length,omitted:images.length-relationships.length};
  }
  async function exportDocx() {
    const host=document.getElementById('manualThesisFotDocument');
    if (!host || host.hidden || !host.innerHTML.trim()) {
      const status=document.getElementById('manualThesisFotStatus');
      if(status){status.className='status-msg error';status.textContent='Assemble the thesis first, then export the DOCX.';}
      return;
    }
    const button=document.getElementById(buttonId);if(button)button.disabled=true;
    const status=document.getElementById('manualThesisFotStatus');
    if(status){status.className='status-msg is-info';status.textContent='Preparing editable Word document and embedding authorized project images…';}
    try {
    const title=host.querySelector('.manual-thesis-fot-cover h1')?.textContent?.trim()||'OcuEd Thesis';
    const prepared=await prepareImages(host);
    const LAY=(typeof window!=='undefined'&&typeof window.OcuEdThesisLayout==='function'&&window.OcuEdThesisLayout())||null;
    const FONT=LAY?String(LAY.font).replace(/[^A-Za-z0-9 \-]/g,''):'Times New Roman';
    const RULES=(typeof window!=='undefined'&&typeof window.OcuEdThesisRules==='function'&&window.OcuEdThesisRules())||null;
    const HEAD=String(Math.round(Number(RULES&&RULES.heading_size_pt||14)*2));
    const SIZE=String(LAY?Math.round(Number(LAY.sizePt)*2):24),LINE=String(LAY?Math.round(Number(LAY.line)*240):480);
    const files={
      '[Content_Types].xml':'<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>',
      '_rels/.rels':'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>',
      'word/_rels/document.xml.rels':'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+prepared.relationships.join('')+'<Relationship Id="rIdStyles1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdSettings1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/><Relationship Id="rIdFooter1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/></Relationships>',
      'word/footer1.xml':'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>',
      // Word fills in the contents page numbers when the file is opened.
      'word/settings.xml':'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:updateFields w:val="true"/></w:settings>',
      'word/document.xml':buildDocument(host,prepared.map),
      'word/styles.xml':'<?xml version="1.0" encoding="UTF-8"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="'+FONT+'" w:hAnsi="'+FONT+'" w:cs="'+FONT+'" w:eastAsia="'+FONT+'"/><w:sz w:val="'+SIZE+'"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:line="'+LINE+'" w:lineRule="auto" w:after="0"/><w:jc w:val="both"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:sz w:val="'+HEAD+'"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/></w:pPr><w:rPr><w:b/><w:sz w:val="24"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:rPr><w:b/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="Caption"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:sz w:val="24"/></w:rPr></w:style></w:styles>',
      'docProps/core.xml':'<?xml version="1.0" encoding="UTF-8"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>'+xml(title)+'</dc:title><dc:creator>OcuEd</dc:creator></cp:coreProperties>'
    };
    Object.assign(files,prepared.files);
    const blob=zipStore(files), url=URL.createObjectURL(blob), a=document.createElement('a');
    a.href=url; a.download=(title.replace(/[^a-z0-9]+/gi,'_').replace(/^_|_$/g,'')||'OcuEd_Thesis')+'.docx';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),30000);
    if(status){status.className='status-msg is-success';status.textContent='Editable DOCX exported with '+prepared.embedded+' embedded image(s). '+(prepared.omitted?prepared.omitted+' image(s) could not be embedded and remain labelled placeholders.':'All assembled images were embedded.');}
    } catch(error) {
      console.error('OcuEd DOCX export failed:',error);
      if(status){status.className='status-msg is-error';status.textContent='DOCX export failed: '+(error.message||'Unexpected browser error')+'. Your saved thesis chapters are unchanged.';}
    } finally {if(button)button.disabled=false;}
  }
  function install() {
    const button=document.getElementById(buttonId);
    if(button && !button.dataset.bound){button.dataset.bound='1';button.addEventListener('click',exportDocx);}
  }
  if(typeof window!=='undefined')window.OcuEdDocx={exportDocx};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install,{once:true});else install();
  document.addEventListener('click',event=>{if(event.target?.id==='manualThesisAssembleFot')setTimeout(install,0);});
})();