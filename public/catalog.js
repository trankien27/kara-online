const samples = [
  ['Fi9Ij9rTvCc', 'Karaoke Nàng Thơ – Hoàng Dũng', 'VietKTV', 'Nhạc trẻ'],
  ['EdKHI_zRYeY', 'Có Chàng Trai Viết Lên Cây – Phan Mạnh Quỳnh', 'Karaoke - Sing your heart', 'Nhạc trẻ', 'Tone nam'],
  ['9jUNqo_oMBw', 'Diễm Xưa – Karaoke Guitar', 'KARAOKE NBC', 'Nhạc trữ tình', 'Tone nam', 'Acoustic'],
  ['x8N7dNEcXRc', 'Một Đêm Say – Karaoke', 'Nam Trân Entertainment', 'Nhạc trẻ', 'Tone nam'],
  ['NmxVzHJdyeM', 'Bước Qua Mùa Cô Đơn & Bước Qua Nhau', 'HITO KARAOKE', 'Nhạc trẻ', 'Tone nam'],
  ['NUGrWJGTH0E', 'Cát Bụi – Acoustic Karaoke', 'Karaoke Guitar VN', 'Nhạc trữ tình', 'Tone nam', 'Acoustic'],
  ['7Uq_sBWwpc4', 'Nàng Thơ – Hoàng Dũng (Tone Nữ)', 'Quân Masu - Karaoke', 'Nhạc trẻ', 'Tone nữ'],
  ['NzYaBnmECIo', 'Diễm Xưa – Karaoke Guitar (Tone Nữ)', 'KARAOKE NBC', 'Nhạc trữ tình', 'Tone nữ', 'Acoustic'],
];

export const videoIdPattern = /^[\w-]{11}$/;
export const thumbnailFor = (id) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

export const catalog = samples.map(([id, title, channel, ...tags]) => ({
  id, title, channel, tags, thumbnail: thumbnailFor(id),
}));
