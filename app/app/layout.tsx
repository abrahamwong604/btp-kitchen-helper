import './globals.css';
import type {Metadata} from 'next';
export const metadata:Metadata={title:"Chat with Abraham's AI kitchen helper",description:'Bow to Plates kitchen helper'};
export default function Layout({children}:{children:React.ReactNode}){return <html lang="en"><body>{children}</body></html>}
