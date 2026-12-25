import 'dotenv/config';
import app from './app';

const port = Number(process.env.PORT || 5000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid PORT');
app.listen(port, '127.0.0.1', () => {
  console.log('RecruitIQ API http://127.0.0.1:' + port + '/api/health');
});
