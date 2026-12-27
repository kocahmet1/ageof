// Offline texture packing. See README.md for the sources and the optional sharp dependency.
const sharp = require('sharp');
const fs = require('node:fs');
const path = require('node:path');
const source = process.argv[2];
const output = path.resolve(__dirname, '../../public/assets/inside/materials');
const input = name => path.join(source, name);
const clamp = x => Math.max(0, Math.min(255, Math.round(x)));
const encode = (data, width, height, name, quality) =>
  sharp(data, {raw: {width, height, channels: 3}}).webp({quality, smartSubsample: true}).toFile(path.join(output, name + '.webp'));

const names = ['pavement_01', 'asphalt_02', 'white_plaster_rough_01', 'rough_concrete',
  'fine_grained_wood', 'bark_brown_02', 'red_slate_roof_tiles_01', 'large_grey_tiles'];
async function layer(name, size) {
  const map = type => sharp(input(name + '_' + type + '_1k.jpg')).resize(size, size, {fit:'fill'}).removeAlpha().toColourspace('srgb').raw().toBuffer();
  const [albedo, normal, arm] = await Promise.all([map(name === 'fine_grained_wood' ? 'col' : 'diff'), map('nor_gl'), map('arm')]);
  // Keep the painted colours of the town. Store the scanned variation around a neutral 50%.
  const avg = [0,0,0];
  for (let i=0;i<albedo.length;i++) avg[i%3] += albedo[i] / (size*size);
  for (let i=0;i<albedo.length;i+=3) {
    for (let j=0;j<3;j++) albedo[i+j] = clamp(128 * albedo[i+j] / avg[j] * (.32+.68*arm[i]/255));
    normal[i+2] = arm[i+1]; // normal Z is recovered in the fragment shader
  }
  return {albedo, normal};
}

// Radiance scanlines store four individually run-length encoded channels.
function sky(name, file) {
  const bytes = fs.readFileSync(input(name + '_2k.hdr'));
  const header = bytes.subarray(0,512).toString('ascii').match(/-Y (\d+) \+X (\d+)\n/);
  const width = +header[2], height = +header[1]/2;
  let off = header.index+header[0].length;
  const row = Buffer.alloc(width*4), rgb = new Float32Array(width*height*3);
  const hist = [];
  let brightest = 0, sun;
  for (let y=0;y<height;y++) {
    if (bytes.readUInt16BE(off)!==514 || bytes.readUInt16BE(off+2)!==width) throw Error('Expected RGBE RLE');
    off += 4;
    for (let i=0;i<row.length;) {
      const run = bytes[off++];
      if (!run) throw Error('Invalid run');
      if (run>128) { row.fill(bytes[off++],i,i+run-128); i+=run-128; }
      else { bytes.copy(row,i,off,off+run); off+=run; i+=run; }
    }
    for (let x=0;x<width;x++) {
      const i = 3*(y*width+x);
      const scale = 2**(row[x+3*width]-136);
      for (let j=0;j<3;j++) rgb[i+j]=row[x+j*width]*scale;
      const l = rgb[i]*.26 + rgb[i+1]*.64 + rgb[i+2]*.1;
      if (l>brightest) { brightest=l; sun=[x/width, y/height]; }
      if (i%48===0) hist.push(l);
    }
  }
  hist.sort((a,b)=>a-b);
  const exposure = (file==='day'?.30:.21)/hist[hist.length>>1];
  console.log(file, 'sun position', sun, 'exposure', exposure);
  // Strip the ground and store up to 15 units of linear radiance in logarithmic RGB.
  const result = Buffer.alloc(rgb.length);
  for (let i=0;i<rgb.length;i++) result[i]=clamp(Math.log2(1+rgb[i]*exposure*4)*42.5);
  return encode(result,width,height,file,94);
}

async function faces() {
  // Local variation only, preserving each actor's own head, skin colour and features.
  const size = 1024;
  const read = (name,blur=0) => {
    let photo = sharp(input(name)).resize(size,size);
    if (blur) photo = photo.blur(blur);
    return photo.greyscale().raw().toBuffer();
  };
  const disp = 'Infinite-Level_02_Disp_NoSmoothUV-4096.jpg';
  const [c, c0, h, h0, spec] = await Promise.all([read('Map-COL.jpg'),read('Map-COL.jpg',8),read(disp),read(disp,3),read('Map-SPEC.jpg')]);
  const data=Buffer.alloc(size*size*3);
  for (let i=0;i<c.length;i++) {
    data[3*i]=clamp(128+3*(c[i]-c0[i]));
    data[3*i+1]=clamp(128+13*(h[i]-h0[i]));
    data[3*i+2]=spec[i];
  }
  await encode(data,size,size,'skin',94);
  const knit = await layer('cotton_jersey',512), denim = await layer('denim_fabric_04',512);
  const cloth = Buffer.alloc(512*512*3);
  for (let i=0;i<cloth.length;i+=3) {
    cloth[i]=knit.albedo[i]; cloth[i+1]=denim.albedo[i]; cloth[i+2]=knit.normal[i+1];
  }
  await encode(cloth,512,512,'cloth',92);
}

async function build() {
  fs.mkdirSync(output,{recursive:true});
  await sky('kloofendal_48d_partly_cloudy_puresky','day');
  await sky('qwantani_sunset_puresky','dusk');
  await faces();
  const size = 768, layers = [];
  for (const name of names) layers.push(await layer(name,size));
  for (const key of ['albedo','normal']) {
    await encode(Buffer.concat(layers.map(l=>l[key])),size,size*names.length,key,90);
  }
}
build().catch(err=>{ console.error(err); process.exitCode=1; });
