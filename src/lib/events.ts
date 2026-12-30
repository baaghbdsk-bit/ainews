export type AIEvent = {
  id:string; title:string; kind:'Conference'|'Deadline'|'Launch'|'Keynote';
  start:string; end?:string; source:string;
};
const icml='https://icml.cc/Conferences/2027/CallForPapers';
export const calendar:AIEvent[]=[
  {id:'icml-27-abstract',title:'ICML abstract submission',kind:'Deadline',start:'2027-01-15T11:59:00Z',source:icml},
  {id:'icml-27-paper',title:'ICML full paper submission',kind:'Deadline',start:'2027-01-23T11:59:00Z',source:icml},
  {id:'aaai-27',title:'AAAI 2027 · Montréal',kind:'Conference',start:'2027-02-16',end:'2027-02-23',source:'https://aaai.org/conference/aaai/aaai-27/'},
  {id:'gtc-27',title:'NVIDIA GTC · San Jose',kind:'Conference',start:'2027-03-14',end:'2027-03-18',source:'https://www.nvidia.com/gtc/faq/'},
  {id:'gtc-27-keynote',title:'NVIDIA GTC keynote',kind:'Keynote',start:'2027-03-15',source:'https://www.nvidia.com/gtc/conference-schedule/'},
  {id:'iclr-27',title:'ICLR 2027',kind:'Conference',start:'2027-04-26',end:'2027-04-30',source:'https://iclr.cc/Conferences/2027'},
  {id:'icml-27',title:'ICML 2027 · Rio de Janeiro',kind:'Conference',start:'2027-07-31',end:'2027-08-06',source:icml},
];

export function reminder(event:AIEvent,now=new Date()) {
  const stamp=(value:string)=>value.replace(/[-:]/g,'').replace(/\.\d+Z/,'Z');
  const timed=event.start.includes('T');
  const end=new Date(Date.parse(event.end ?? event.start)+(timed?60000:86400000)).toISOString();
  const type=timed?'':';VALUE=DATE';
  return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//NeuBench//AI calendar//EN','BEGIN:VEVENT',
    'UID:'+event.id+'@neubench','DTSTAMP:'+stamp(now.toISOString()),
    'DTSTART'+type+':'+stamp(event.start),'DTEND'+type+':'+stamp(timed?end:end.slice(0,10)),
    'SUMMARY:'+event.title,'URL:'+event.source,'BEGIN:VALARM','ACTION:DISPLAY','TRIGGER:-P1D',
    'DESCRIPTION:'+event.title+' tomorrow','END:VALARM','END:VEVENT','END:VCALENDAR',''].join('\r\n');
}
