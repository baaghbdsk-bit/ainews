import { SiteHeader } from '@/app/site-header';
import { Agenda } from './agenda';

export const metadata={title:'AI events and research deadlines · NeuBench',alternates:{canonical:'/events'}};
export default function EventsPage(){
  return <main className="site-frame archive-page">
    <SiteHeader className="story-article-topbar"/>
    <Agenda/>
  </main>;
}
