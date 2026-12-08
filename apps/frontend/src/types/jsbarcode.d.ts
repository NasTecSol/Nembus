declare module "jsbarcode" {
  interface JsBarcodeOptions {
    format?: string;
    width?: number;
    height?: number;
    margin?: number;
    fontSize?: number;
    textMargin?: number;
    displayValue?: boolean;
    [key: string]: unknown;
  }

  function JsBarcode(
    element: SVGElement | HTMLCanvasElement | string,
    text: string,
    options?: JsBarcodeOptions
  ): void;

  export default JsBarcode;
}
