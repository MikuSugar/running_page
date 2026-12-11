import logo from '@assets/miku/logo.webp';

interface ISiteMetadataResult {
  siteTitle: string;
  siteUrl: string;
  description: string;
  logo: string;
  navLinks: {
    name: string;
    url: string;
  }[];
}

const basePath = import.meta.env.BASE_URL;

const data: ISiteMetadataResult = {
  siteTitle: 'MikuSugar Running',
  siteUrl: 'https://mikusugar.me/running_page/',
  logo,
  description: 'MikuSugar 的个人跑步主页',
  navLinks: [
    {
      name: 'Summary',
      url: `${basePath}summary`,
    },
    {
      name: 'Blog',
      url: 'https://mikusugar.me',
    },
    {
      name: 'About',
      url: `${basePath}about`,
    },
  ],
};

export default data;
