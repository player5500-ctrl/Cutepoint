import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "隱私權政策｜萌點3D",
  description: "萌點3D 創客工作室如何蒐集、使用與保護您的個人資料。",
};

const UPDATED = "2026 年 12 月 29 日";
const link = "underline text-brand-orange break-all";
const Ext = ({ href, children }: { href: string; children: ReactNode }) => (
  <a className={link} href={href} target="_blank" rel="noreferrer">{children}</a>
);

const SECTIONS: { title: string; body: ReactNode }[] = [
  {
    title: "一、適用範圍",
    body: (
      <p>
        本政策說明萌點3D 創客工作室（Cutepoint 3D Studio，以下稱「我們」）在本網站 cutepoint.vercel.app 如何蒐集、使用與保護您的個人資料。
      </p>
    ),
  },
  {
    title: "二、我們蒐集的資料",
    body: (
      <ul className="list-disc pl-5 space-y-1.5">
        <li><strong>詢價與聯絡資料</strong>：您在詢價表單填寫的稱呼、LINE ID、電話、電子郵件、製作需求，以及您上傳的照片或模型檔。</li>
        <li><strong>網站使用紀錄</strong>：透過 Google Analytics 取得的瀏覽頁面、來源網站、裝置與瀏覽器類型等統計資料，無法直接辨識您是誰。</li>
        <li><strong>社群公開留言</strong>：您在我們的 Facebook 粉絲專頁或 Instagram 貼文下方的公開留言內容，用來回覆您的詢問；我們不儲存留言者的姓名。</li>
      </ul>
    ),
  },
  {
    title: "三、使用目的",
    body: (
      <ul className="list-disc pl-5 space-y-1.5">
        <li>回覆詢價、報價、製作與交付您委託的作品，以及後續的售後服務。</li>
        <li>了解網站與社群內容的使用情形，改善服務。</li>
        <li>我們不會將您的資料用於上述以外的用途，也不會出售給任何人。</li>
      </ul>
    ),
  },
  {
    title: "四、資料的保存與提供",
    body: (
      <ul className="list-disc pl-5 space-y-1.5">
        <li>詢價資料與上傳的檔案存放在需要管理密碼才能存取的儲存空間，只有我們的管理人員可以查看。</li>
        <li>資料保存至完成委託及售後服務所需的期間；您可以隨時要求我們刪除。</li>
        <li>為了提供服務，資料會經由下列服務商處理：Vercel（網站代管與檔案儲存）、Google（網站分析、電子郵件通知及內部作業用的試算表）、LINE 與 Meta（當您選擇用這些管道聯絡我們時）。</li>
        <li>除法律要求外，我們不會把您的資料提供給其他第三方。</li>
        <li>您上傳的照片若包含其他人，請先取得對方同意。</li>
      </ul>
    ),
  },
  {
    title: "五、Cookie",
    body: (
      <p>
        本網站使用 Google Analytics 的 Cookie 統計造訪情形。您可以在瀏覽器設定中封鎖或刪除 Cookie，不影響瀏覽與詢價。
      </p>
    ),
  },
  {
    title: "六、YouTube API 服務（僅限管理後台）",
    body: (
      <ul className="list-disc pl-5 space-y-1.5">
        <li>本網站的管理後台使用 YouTube API 服務，讓我們查看自己 YouTube 頻道的影片成效。一般訪客不會被要求授權，我們也不會透過 YouTube API 取得訪客的任何資料。</li>
        <li>經頻道擁有者授權後，後台以唯讀方式取得該頻道的名稱、影片清單、標題、縮圖、發布時間、片長，以及觀看次數、按讚、留言、分享、觀看時間、訂閱變化等統計數據。後台不會上傳、修改或刪除任何 YouTube 內容。</li>
        <li>這些資料只存放在管理後台，僅供我們內部分析使用，不提供給第三方。</li>
        <li>授權可隨時在後台「解除連接」，或到 <Ext href="https://security.google.com/settings/security/permissions">Google 帳戶的安全性設定頁</Ext> 撤銷。解除連接後，已儲存的 YouTube 資料會一併刪除；授權失效超過 30 天時也會自動刪除。</li>
        <li>使用 YouTube API 服務即表示同意 <Ext href="https://www.youtube.com/t/terms">YouTube 服務條款</Ext>；Google 如何處理資料請參閱 <Ext href="http://www.google.com/policies/privacy">Google 隱私權政策</Ext>。</li>
      </ul>
    ),
  },
  {
    title: "七、您的權利",
    body: (
      <p>
        您可以向我們查詢、閱覽您的個人資料，要求提供複本、補充或更正，也可以要求停止蒐集、處理、利用或刪除。若您選擇不提供聯絡資料，我們將無法回覆詢價。
      </p>
    ),
  },
  {
    title: "八、聯絡我們",
    body: (
      <ul className="list-disc pl-5 space-y-1.5">
        <li>電子郵件：<a className={link} href="mailto:yumancheng123@gmail.com">yumancheng123@gmail.com</a></li>
        <li>電話：<a className={link} href="tel:0938017081">0938017081</a></li>
        <li>地址：新北市土城區中央路四段51號</li>
      </ul>
    ),
  },
  {
    title: "九、政策修訂",
    body: <p>本政策如有修訂，會公布在本頁並更新下方日期。</p>,
  },
];

export default function PrivacyPage() {
  return (
    <div className="w-full py-12 md:py-16 bg-brand-cream/20">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="text-center space-y-3">
          <h1 className="text-3xl sm:text-4xl font-black text-brand-dark">隱私權政策</h1>
          <p className="text-sm text-brand-muted font-medium">最後更新：{UPDATED}</p>
        </div>
        <div className="bg-white rounded-3xl border border-brand-border/60 shadow-sm p-6 sm:p-8 space-y-7 text-sm text-brand-dark leading-relaxed">
          {SECTIONS.map((s) => (
            <section key={s.title} className="space-y-2">
              <h2 className="text-base font-black">{s.title}</h2>
              {s.body}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
