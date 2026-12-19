import type { ResultPlaque } from './resultPlaque';

const navy = '#123E59';
const burgundy = '#A61E4D';
const paper = '#FBF9F6';
const face = 'system-ui, sans-serif';

function loadImage(path: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo cargar el logo.'));
    img.src = path;
  });
}

let brand: Promise<[HTMLImageElement, HTMLImageElement]> | undefined;

export async function renderResultPlaque(data: ResultPlaque): Promise<Blob> {
  // Use the same artwork and view boxes as the EquiDate website header.
  brand ??= Promise.all([loadImage('/equidate-symbol.png'), loadImage('/equidate-wordmark.png')]).catch(error => {
    brand = undefined;
    throw error;
  });
  const [symbol, wordmark] = await brand;
  const canvas = document.createElement('canvas');
  canvas.width = 1440;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No se pudo crear la imagen.');
  const text = (value: string, x: number, y: number, max: number, style: string, size: number, color: string) => {
    ctx.font = `${style} ${size}px ${face}`;
    const measured = ctx.measureText(value).width;
    if (measured > max) ctx.font = `${style} ${Math.floor(size * max / measured)}px ${face}`;
    ctx.fillStyle = color;
    ctx.fillText(value, x, y, max);
  };
  ctx.save();
  // Transparent outside the rounded card, opaque inside on any photo.
  ctx.beginPath();
  ctx.roundRect(0, 0, 1440, 512, 36);
  ctx.clip();
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, 1440, 512);
  ctx.fillStyle = navy;
  ctx.fillRect(0, 0, 1440, 132);
  const symbolWidth = 74 * 4075 / 3618;
  const wordWidth = 235;
  const wordHeight = wordWidth * 1596 / 4787;
  const gap = 23;
  const logoX = (1440 - symbolWidth - wordWidth - gap * 2 - 4) / 2;
  ctx.drawImage(symbol, 630, 761, 4075, 3618, logoX, 29, symbolWidth, 74);
  ctx.fillStyle = burgundy;
  ctx.beginPath();
  ctx.roundRect(logoX + symbolWidth + gap, 35, 4, 62, 2);
  ctx.fill();
  ctx.drawImage(wordmark, 153, 1806, 4787, 1596, logoX + symbolWidth + gap * 2 + 4, (132 - wordHeight) / 2, wordWidth, wordHeight);
  ctx.textBaseline = 'middle';
  text(data.eventName, 56, 181, 1328, '750', 52, navy);
  if(data.championship){
    ctx.fillStyle=burgundy;
    ctx.beginPath();
    ctx.roundRect(56,241,476,216,24);
    ctx.fill();
    ctx.textAlign='center';
    text(data.rank,294,328,430,'800',74,'#FFFFFF');
    text('CAMPEONATO',294,401,410,'750',35,'#FFFFFF');
    ctx.textAlign='left';
    text(data.rider,575,316,809,'800',59,navy);
    text(data.horse,575,392,809,'italic 750',51,'#50565D');
  }else{
  text(data.classLabel, 56, 241, 1328, '600', 42, navy);
  text(data.category, 56, 295, 1328, '750', 38, navy);
  ctx.fillStyle = burgundy;
  ctx.beginPath();
  ctx.roundRect(56, 342, 126, 126, 24);
  ctx.fill();
  ctx.textAlign = 'center';
  text(data.rank, 119, 409, 104, '800', 65, '#FFFFFF');
  ctx.textAlign = 'left';
  text(data.rider, 213, 376, 1171, '800', 59, navy);
  text(data.horse, 213, 439, 1171, 'italic 750', 51, '#50565D');
  }
  ctx.restore();
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('No se pudo exportar el PNG.')), 'image/png');
  });
}

export async function downloadResultPlaque(data: ResultPlaque) {
  const blob = await renderResultPlaque(data);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = data.filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
