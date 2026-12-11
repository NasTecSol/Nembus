package schema

// SAP Business One Table Constants
const (
	TableOWHS = "OWHS" // Warehouses / Stores
	TableOBIN = "OBIN" // Storage Locations / Bins
	TableOUSR = "OUSR" // Users
	TableOSLP = "OSLP" // Sales Employees / Cashiers
	TableOUOM = "OUOM" // Units of Measure
	TableOUGP = "OUGP" // UoM Groups
	TableUGP1 = "UGP1" // UoM Group Definitions
	TableOITB = "OITB" // Item Groups / Categories
	TableOMRG = "OMRG" // Manufacturers / Brands
	TableOITM = "OITM" // Item Master Data / Products
	TableOBCD = "OBCD" // Bar Codes
	TableITM1 = "ITM1" // Item Price Lists
	TableITM9 = "ITM9" // Item UoM Prices per Price List
	TableOPLN = "OPLN" // Price Lists
	TableOITW = "OITW" // Item Warehouse Info / Inventory Stock
	TableOIBQ = "OIBQ" // Bin Location Accumulators
	TableNNM1 = "NNM1" // Document Numbering Series
	TableOFPR = "OFPR" // Posting Periods
	TableOCRD = "OCRD" // Business Partners (Customers / Suppliers)
	TableCRD1 = "CRD1" // BP Addresses
	TableORDR = "ORDR" // Sales Orders Header
	TableRDR1 = "RDR1" // Sales Orders Lines
	TableOINV = "OINV" // A/R Invoices Header
	TableINV1 = "INV1" // A/R Invoices Lines
	TableOPOR = "OPOR" // Purchase Orders Header
	TablePOR1 = "POR1" // Purchase Orders Lines
	TableOPDN = "OPDN" // Goods Receipt PO Header
	TablePDN1 = "PDN1" // Goods Receipt PO Lines
	TableOINM = "OINM" // Item Ledger / Stock Movements
	TableORCT = "ORCT" // Incoming Payments Header
	TableRCT2 = "RCT2" // Incoming Payments Invoices
	TableORIN = "ORIN" // A/R Credit Memos Header
	TableRIN1 = "RIN1" // A/R Credit Memos Lines
	TableORDN = "ORDN" // A/R Returns Header
	TableRDN1 = "RDN1" // A/R Returns Lines
	TableOWTR = "OWTR" // Inventory Transfers Header
	TableWTR1 = "WTR1" // Inventory Transfers Lines
	TableOCTG = "OCTG" // Payment Terms Groups
	TableOVPM = "OVPM" // Outgoing Payments Header
	TableVPM2 = "VPM2" // Outgoing Payments - Documents Allocation
	TableOADM = "OADM" // Company Administration / Info
)

// SQL Queries for SAP Business One Inspection and Extraction

const QuerySAPVersion = `
SELECT 
    ISNULL(CompnyName, '') AS CompnyName,
    ISNULL(Version, '') AS Version,
    ISNULL(RevNum, '') AS RevNum,
    ISNULL(CompnyAddr, '') AS CompnyAddr
FROM OADM;
`

const QueryTableCounts = `
SELECT 
    'OWHS' AS TableName, COUNT(1) AS TotalCount FROM OWHS
UNION ALL
SELECT 
    'OBIN' AS TableName, COUNT(1) AS TotalCount FROM OBIN
UNION ALL
SELECT 
    'OUSR' AS TableName, COUNT(1) AS TotalCount FROM OUSR
UNION ALL
SELECT 
    'OSLP' AS TableName, COUNT(1) AS TotalCount FROM OSLP
UNION ALL
SELECT 
    'OUOM' AS TableName, COUNT(1) AS TotalCount FROM OUOM
UNION ALL
SELECT 
    'OUGP' AS TableName, COUNT(1) AS TotalCount FROM OUGP
UNION ALL
SELECT 
    'OITB' AS TableName, COUNT(1) AS TotalCount FROM OITB
UNION ALL
SELECT 
    'OMRG' AS TableName, COUNT(1) AS TotalCount FROM OMRG
UNION ALL
SELECT 
    'OITM' AS TableName, COUNT(1) AS TotalCount FROM OITM
UNION ALL
SELECT 
    'OBCD' AS TableName, COUNT(1) AS TotalCount FROM OBCD
UNION ALL
SELECT 
    'OITW' AS TableName, COUNT(1) AS TotalCount FROM OITW
UNION ALL
SELECT 
    'OPLN' AS TableName, COUNT(1) AS TotalCount FROM OPLN
UNION ALL
SELECT 
    'ITM1' AS TableName, COUNT(1) AS TotalCount FROM ITM1 WHERE Price > 0
UNION ALL
SELECT 
    'OCRD_C' AS TableName, COUNT(1) AS TotalCount FROM OCRD WHERE CardType = 'C'
UNION ALL
SELECT 
    'OCRD_S' AS TableName, COUNT(1) AS TotalCount FROM OCRD WHERE CardType = 'S'
UNION ALL
SELECT 
    'ORDR' AS TableName, COUNT(1) AS TotalCount FROM ORDR
UNION ALL
SELECT 
    'OINV' AS TableName, COUNT(1) AS TotalCount FROM OINV
UNION ALL
SELECT 
    'OPOR' AS TableName, COUNT(1) AS TotalCount FROM OPOR
UNION ALL
SELECT 
    'OPDN' AS TableName, COUNT(1) AS TotalCount FROM OPDN
UNION ALL
SELECT 
    'OINM' AS TableName, COUNT(1) AS TotalCount FROM OINM
UNION ALL
SELECT 
    'ORCT' AS TableName, COUNT(1) AS TotalCount FROM ORCT;
`

const QueryStores = `
SELECT 
    WhsCode,
    ISNULL(WhsName, '') AS WhsName,
    ISNULL(Locked, 'N') AS Locked,
    ISNULL(Street, '') AS Street,
    ISNULL(City, '') AS City,
    ISNULL(Country, '') AS Country,
    ISNULL(ZipCode, '') AS ZipCode
FROM OWHS
ORDER BY WhsCode;
`

const QueryBranches = `
SELECT 
    BPLId,
    ISNULL(BPLName, '') AS BPLName,
    ISNULL(Disabled, 'N') AS Disabled
FROM OBPL
ORDER BY BPLId;
`

const QueryCompanyInfo = `
SELECT TOP 1
    ISNULL(CompnyName, '') AS CompnyName
FROM OADM;
`

const QueryStorageLocations = `
SELECT 
    AbsEntry,
    BinCode,
    WhsCode,
    ISNULL(Descr, '') AS Descr,
    ISNULL(Disabled, 'N') AS Disabled
FROM OBIN
ORDER BY AbsEntry;
`

const QueryUsers = `
SELECT 
    USERID,
    ISNULL(USER_CODE, '') AS USER_CODE,
    ISNULL(U_NAME, '') AS U_NAME,
    ISNULL(E_Mail, '') AS E_Mail,
    ISNULL(Locked, 'N') AS Locked
FROM OUSR
ORDER BY USERID;
`

const QueryCashiers = `
SELECT 
    SlpCode,
    ISNULL(SlpName, '') AS SlpName,
    ISNULL(Memo, '') AS Memo,
    ISNULL(Active, 'Y') AS Active,
    ISNULL(Email, '') AS Email,
    ISNULL(Telephone, '') AS Telephone
FROM OSLP
ORDER BY SlpCode;
`

const QueryUOM = `
WITH AllUoms AS (
    SELECT 
        UomEntry,
        LTRIM(RTRIM(UomCode)) AS UomCode,
        ISNULL(UomName, UomCode) AS UomName,
        ISNULL(Locked, 'N') AS Locked
    FROM OUOM
    WHERE UomCode IS NOT NULL AND LTRIM(RTRIM(UomCode)) <> ''
    UNION
    SELECT 
        -1 AS UomEntry,
        LTRIM(RTRIM(InvntryUom)) AS UomCode,
        LTRIM(RTRIM(InvntryUom)) AS UomName,
        'N' AS Locked
    FROM OITM
    WHERE InvntryUom IS NOT NULL AND LTRIM(RTRIM(InvntryUom)) <> ''
    UNION
    SELECT 
        -1 AS UomEntry,
        LTRIM(RTRIM(SalUnitMsr)) AS UomCode,
        LTRIM(RTRIM(SalUnitMsr)) AS UomName,
        'N' AS Locked
    FROM OITM
    WHERE SalUnitMsr IS NOT NULL AND LTRIM(RTRIM(SalUnitMsr)) <> ''
    UNION
    SELECT 
        -1 AS UomEntry,
        LTRIM(RTRIM(BuyUnitMsr)) AS UomCode,
        LTRIM(RTRIM(BuyUnitMsr)) AS UomName,
        'N' AS Locked
    FROM OITM
    WHERE BuyUnitMsr IS NOT NULL AND LTRIM(RTRIM(BuyUnitMsr)) <> ''
)
SELECT 
    UomEntry,
    UomCode,
    UomName,
    Locked
FROM (
    SELECT 
        UomEntry,
        UomCode,
        UomName,
        Locked,
        ROW_NUMBER() OVER (PARTITION BY UomCode ORDER BY CASE WHEN UomEntry > 0 THEN 0 ELSE 1 END) AS rn
    FROM AllUoms
) t
WHERE rn = 1
ORDER BY UomCode;
`

const QueryUOMFallback = `
WITH ItemUoms AS (
    SELECT 
        -1 AS UomEntry,
        LTRIM(RTRIM(InvntryUom)) AS UomCode,
        LTRIM(RTRIM(InvntryUom)) AS UomName,
        'N' AS Locked
    FROM OITM
    WHERE InvntryUom IS NOT NULL AND LTRIM(RTRIM(InvntryUom)) <> ''
    UNION
    SELECT 
        -1 AS UomEntry,
        LTRIM(RTRIM(SalUnitMsr)) AS UomCode,
        LTRIM(RTRIM(SalUnitMsr)) AS UomName,
        'N' AS Locked
    FROM OITM
    WHERE SalUnitMsr IS NOT NULL AND LTRIM(RTRIM(SalUnitMsr)) <> ''
    UNION
    SELECT 
        -1 AS UomEntry,
        LTRIM(RTRIM(BuyUnitMsr)) AS UomCode,
        LTRIM(RTRIM(BuyUnitMsr)) AS UomName,
        'N' AS Locked
    FROM OITM
    WHERE BuyUnitMsr IS NOT NULL AND LTRIM(RTRIM(BuyUnitMsr)) <> ''
)
SELECT DISTINCT
    UomEntry,
    UomCode,
    UomName,
    Locked
FROM ItemUoms
WHERE UomCode <> ''
ORDER BY UomCode;
`

const QueryUOMGroups = `
SELECT 
    g.UgpEntry,
    g.UgpCode,
    ISNULL(g.UgpName, g.UgpCode) AS UgpName,
    g.BaseUom AS BaseUomEntry,
    bu.UomCode AS BaseUomCode,
    ISNULL(d.UomEntry, g.BaseUom) AS AltUomEntry,
    ISNULL(au.UomCode, bu.UomCode) AS AltUomCode,
    ISNULL(d.AltQty, 1.0) AS AltQty,
    ISNULL(d.BaseQty, 1.0) AS BaseQty
FROM OUGP g
INNER JOIN OUOM bu ON g.BaseUom = bu.UomEntry
LEFT JOIN UGP1 d ON g.UgpEntry = d.UgpEntry
LEFT JOIN OUOM au ON d.UomEntry = au.UomEntry
ORDER BY g.UgpEntry, d.LineNum;
`

const QueryCategories = `
SELECT 
    ItmsGrpCod,
    ISNULL(ItmsGrpNam, '') AS ItmsGrpNam
FROM OITB
ORDER BY ItmsGrpCod;
`

const QueryBrands = `
SELECT 
    FirmCode,
    ISNULL(FirmName, '') AS FirmName
FROM OMRG
ORDER BY FirmCode;
`

const QueryProducts = `
SELECT 
    m.ItemCode,
    ISNULL(m.ItemName, '') AS ItemName,
    ISNULL(m.UserText, '') AS UserText,
    ISNULL(m.ItmsGrpCod, 0) AS ItmsGrpCod,
    ISNULL(m.FirmCode, 0) AS FirmCode,
    ISNULL(m.InvntItem, 'Y') AS InvntItem,
    ISNULL(m.SellItem, 'Y') AS SellItem,
    ISNULL(m.PrchseItem, 'Y') AS PrchseItem,
    ISNULL(m.validFor, 'Y') AS validFor,
    ISNULL(m.CodeBars, '') AS CodeBars,
    ISNULL(m.BuyUnitMsr, 'UNIT') AS BuyUnitMsr,
    ISNULL(m.SalUnitMsr, 'UNIT') AS SalUnitMsr,
    COALESCE(
        NULLIF(LTRIM(RTRIM(bu.UomCode)), ''),
        NULLIF(LTRIM(RTRIM(iu.UomCode)), ''),
        NULLIF(LTRIM(RTRIM(m.InvntryUom)), ''),
        'UNIT'
    ) AS InvntryUom,
    ISNULL(m.NumInSale, 1.0) AS NumInSale,
    ISNULL(m.NumInBuy, 1.0) AS NumInBuy,
    ISNULL(m.UgpEntry, -1) AS UgpEntry,
    ISNULL(m.IUoMEntry, -1) AS IUoMEntry,
    ISNULL(m.SUoMEntry, -1) AS SUoMEntry,
    ISNULL(m.PUoMEntry, -1) AS PUoMEntry,
    ISNULL(m.ManSerNum, 'N') AS ManSerNum,
    ISNULL(m.ManBtchNum, 'N') AS ManBtchNum,
    ISNULL(m.VatGourpSa, '') AS VatGourpSa,
    ISNULL(m.AssetItem, 'N') AS AssetItem,
    ISNULL(m.ItemType, 'I') AS ItemType,
    ISNULL(m.AvgPrice, 0.0) AS AvgPrice
FROM OITM m
LEFT JOIN OUGP ug ON m.UgpEntry = ug.UgpEntry AND m.UgpEntry > 0
LEFT JOIN OUOM bu ON ug.BaseUom = bu.UomEntry
LEFT JOIN OUOM iu ON m.IUoMEntry = iu.UomEntry AND m.IUoMEntry > 0
ORDER BY m.ItemCode;
`

const QueryProductsDelta = `
SELECT 
    m.ItemCode,
    ISNULL(m.ItemName, '') AS ItemName,
    ISNULL(m.UserText, '') AS UserText,
    ISNULL(m.ItmsGrpCod, 0) AS ItmsGrpCod,
    ISNULL(m.FirmCode, 0) AS FirmCode,
    ISNULL(m.InvntItem, 'Y') AS InvntItem,
    ISNULL(m.SellItem, 'Y') AS SellItem,
    ISNULL(m.PrchseItem, 'Y') AS PrchseItem,
    ISNULL(m.validFor, 'Y') AS validFor,
    ISNULL(m.CodeBars, '') AS CodeBars,
    ISNULL(m.BuyUnitMsr, 'UNIT') AS BuyUnitMsr,
    ISNULL(m.SalUnitMsr, 'UNIT') AS SalUnitMsr,
    COALESCE(
        NULLIF(LTRIM(RTRIM(bu.UomCode)), ''),
        NULLIF(LTRIM(RTRIM(iu.UomCode)), ''),
        NULLIF(LTRIM(RTRIM(m.InvntryUom)), ''),
        'UNIT'
    ) AS InvntryUom,
    ISNULL(m.NumInSale, 1.0) AS NumInSale,
    ISNULL(m.NumInBuy, 1.0) AS NumInBuy,
    ISNULL(m.UgpEntry, -1) AS UgpEntry,
    ISNULL(m.IUoMEntry, -1) AS IUoMEntry,
    ISNULL(m.SUoMEntry, -1) AS SUoMEntry,
    ISNULL(m.PUoMEntry, -1) AS PUoMEntry,
    ISNULL(m.ManSerNum, 'N') AS ManSerNum,
    ISNULL(m.ManBtchNum, 'N') AS ManBtchNum,
    ISNULL(m.VatGourpSa, '') AS VatGourpSa,
    ISNULL(m.AssetItem, 'N') AS AssetItem,
    ISNULL(m.ItemType, 'I') AS ItemType,
    ISNULL(m.AvgPrice, 0.0) AS AvgPrice
FROM OITM m
LEFT JOIN OUGP ug ON m.UgpEntry = ug.UgpEntry AND m.UgpEntry > 0
LEFT JOIN OUOM bu ON ug.BaseUom = bu.UomEntry
LEFT JOIN OUOM iu ON m.IUoMEntry = iu.UomEntry AND m.IUoMEntry > 0
WHERE (
    m.UpdateDate > CAST(@SinceDate AS DATE)
    OR (m.UpdateDate = CAST(@SinceDate AS DATE) AND ISNULL(m.UpdateTS, 0) >= @SinceTime)
    OR m.CreateDate > CAST(@SinceDate AS DATE)
    OR (m.CreateDate = CAST(@SinceDate AS DATE) AND ISNULL(m.CreateTS, 0) >= @SinceTime)
)
ORDER BY m.ItemCode;
`

const QueryProductBarcodes = `
SELECT 
    b.BcdEntry,
    b.BcdCode,
    b.ItemCode,
    ISNULL(b.UomEntry, -1) AS UomEntry,
    COALESCE(
        NULLIF(LTRIM(RTRIM(u.UomCode)), ''),
        NULLIF(LTRIM(RTRIM(iu.UomCode)), ''),
        NULLIF(LTRIM(RTRIM(m.InvntryUom)), ''),
        ''
    ) AS UomCode,
    CASE
        WHEN LTRIM(RTRIM(ISNULL(b.BcdCode, ''))) <> ''
         AND LTRIM(RTRIM(ISNULL(b.BcdCode, ''))) = LTRIM(RTRIM(ISNULL(m.CodeBars, '')))
        THEN 'Y'
        ELSE 'N'
    END AS IsPrimary
FROM OBCD b
LEFT JOIN OUOM u ON b.UomEntry = u.UomEntry
LEFT JOIN OITM m ON b.ItemCode = m.ItemCode
LEFT JOIN OUOM iu ON m.IUoMEntry = iu.UomEntry
ORDER BY b.BcdEntry;
`

const QueryProductBarcodesDelta = `
SELECT 
    b.BcdEntry,
    b.BcdCode,
    b.ItemCode,
    ISNULL(b.UomEntry, -1) AS UomEntry,
    COALESCE(
        NULLIF(LTRIM(RTRIM(u.UomCode)), ''),
        NULLIF(LTRIM(RTRIM(iu.UomCode)), ''),
        NULLIF(LTRIM(RTRIM(m.InvntryUom)), ''),
        ''
    ) AS UomCode,
    CASE
        WHEN LTRIM(RTRIM(ISNULL(b.BcdCode, ''))) <> ''
         AND LTRIM(RTRIM(ISNULL(b.BcdCode, ''))) = LTRIM(RTRIM(ISNULL(m.CodeBars, '')))
        THEN 'Y'
        ELSE 'N'
    END AS IsPrimary
FROM OBCD b
LEFT JOIN OUOM u ON b.UomEntry = u.UomEntry
INNER JOIN OITM m ON b.ItemCode = m.ItemCode
LEFT JOIN OUOM iu ON m.IUoMEntry = iu.UomEntry
WHERE (
    m.UpdateDate > CAST(@SinceDate AS DATE)
    OR (m.UpdateDate = CAST(@SinceDate AS DATE) AND ISNULL(m.UpdateTS, 0) >= @SinceTime)
    OR m.CreateDate > CAST(@SinceDate AS DATE)
    OR (m.CreateDate = CAST(@SinceDate AS DATE) AND ISNULL(m.CreateTS, 0) >= @SinceTime)
)
ORDER BY b.BcdEntry;
`

const QueryServerNow = `SELECT GETDATE();`
const QueryServerNowOffset = `SELECT SYSDATETIMEOFFSET();`

const QueryInventoryStock = `
SELECT 
    w.ItemCode,
    w.WhsCode,
    ISNULL(w.OnHand, 0.0) AS OnHand,
    ISNULL(w.IsCommited, 0.0) AS IsCommited,
    ISNULL(w.OnOrder, 0.0) AS OnOrder,
    ISNULL(w.MinStock, 0.0) AS MinStock,
    ISNULL(w.MaxStock, 0.0) AS MaxStock,
    ISNULL(pb.BinAbs, CASE WHEN wh.BinActivat = 'Y' THEN ISNULL(wh.DftBinAbs, 0) ELSE 0 END) AS BinAbs,
    ISNULL(pb.BinCode, CASE WHEN wh.BinActivat = 'Y' THEN ISNULL(db.BinCode, '') ELSE '' END) AS BinCode
FROM OITW w WITH (NOLOCK)
LEFT JOIN OWHS wh WITH (NOLOCK) ON wh.WhsCode = w.WhsCode
LEFT JOIN OBIN db WITH (NOLOCK) ON wh.BinActivat = 'Y' AND db.AbsEntry = wh.DftBinAbs
OUTER APPLY (
    SELECT TOP 1 q.BinAbs, b.BinCode
    FROM OIBQ q WITH (NOLOCK)
    INNER JOIN OBIN b WITH (NOLOCK) ON b.AbsEntry = q.BinAbs
    WHERE wh.BinActivat = 'Y'
      AND q.ItemCode = w.ItemCode
      AND q.WhsCode = w.WhsCode
      AND ISNULL(q.OnHandQty, 0) > 0
    ORDER BY CASE WHEN q.BinAbs = wh.DftBinAbs THEN 0 ELSE 1 END, q.OnHandQty DESC, q.BinAbs ASC
) pb
WHERE w.OnHand <> 0 OR w.IsCommited <> 0 OR w.OnOrder <> 0
ORDER BY w.ItemCode, w.WhsCode;
`

const QueryInventoryStockFallback = `
SELECT 
    ItemCode,
    WhsCode,
    ISNULL(OnHand, 0.0) AS OnHand,
    ISNULL(IsCommited, 0.0) AS IsCommited,
    ISNULL(OnOrder, 0.0) AS OnOrder,
    ISNULL(MinStock, 0.0) AS MinStock,
    ISNULL(MaxStock, 0.0) AS MaxStock,
    0 AS BinAbs,
    '' AS BinCode
FROM OITW WITH (NOLOCK)
WHERE OnHand <> 0 OR IsCommited <> 0 OR OnOrder <> 0
ORDER BY ItemCode, WhsCode;
`

const QueryInventoryBinBalances = `
SELECT
    q.ItemCode,
    q.WhsCode,
    q.BinAbs,
    ISNULL(b.BinCode, '') AS BinCode,
    ISNULL(q.OnHandQty, 0.0) AS OnHandQty
FROM OIBQ q WITH (NOLOCK)
INNER JOIN OBIN b WITH (NOLOCK) ON b.AbsEntry = q.BinAbs
WHERE ISNULL(q.OnHandQty, 0) <> 0
ORDER BY q.ItemCode, q.WhsCode, q.OnHandQty DESC, q.BinAbs ASC;
`

// QueryInventoryStockDelta selects OITW rows whose stock balances or warehouse
// min/max levels changed since @SinceDate/@SinceTime using indexed OITM and OINM
// lookups joined back to OITW via UNION (including rows where OnHand = 0 and
// backdated OINM postings created on or after @SinceDate).
const QueryInventoryStockDelta = `
;WITH changed_keys AS (
    SELECT w.ItemCode, w.WhsCode
    FROM OITW w WITH (NOLOCK)
    INNER JOIN OITM m WITH (NOLOCK) ON m.ItemCode = w.ItemCode
    WHERE (w.OnHand <> 0 OR w.IsCommited <> 0 OR w.OnOrder <> 0 OR w.MinStock <> 0 OR w.MaxStock <> 0)
      AND (
          m.UpdateDate > CAST(@SinceDate AS DATE)
          OR (m.UpdateDate = CAST(@SinceDate AS DATE) AND ISNULL(m.UpdateTS, 0) >= @SinceTime)
          OR m.CreateDate > CAST(@SinceDate AS DATE)
          OR (m.CreateDate = CAST(@SinceDate AS DATE) AND ISNULL(m.CreateTS, 0) >= @SinceTime)
      )
    UNION
    SELECT DISTINCT l.ItemCode, l.Warehouse AS WhsCode
    FROM OINM l WITH (NOLOCK)
    WHERE (
          l.CreateDate >= CAST(@SinceDateTime AS DATETIME)
          OR (l.CreateDate = @SinceDate AND (
              CASE WHEN l.DocTime IS NULL THEN 235959
                   WHEN l.DocTime < 10000 THEN l.DocTime * 100
                   ELSE l.DocTime
              END
          ) >= ((@SinceTime / 100) * 100))
          OR (l.CreateDate IS NULL AND l.DocDate >= @SinceDate)
      )
)
SELECT
    w.ItemCode,
    w.WhsCode,
    ISNULL(w.OnHand, 0.0) AS OnHand,
    ISNULL(w.IsCommited, 0.0) AS IsCommited,
    ISNULL(w.OnOrder, 0.0) AS OnOrder,
    ISNULL(w.MinStock, 0.0) AS MinStock,
    ISNULL(w.MaxStock, 0.0) AS MaxStock,
    ISNULL(pb.BinAbs, CASE WHEN wh.BinActivat = 'Y' THEN ISNULL(wh.DftBinAbs, 0) ELSE 0 END) AS BinAbs,
    ISNULL(pb.BinCode, CASE WHEN wh.BinActivat = 'Y' THEN ISNULL(db.BinCode, '') ELSE '' END) AS BinCode
FROM changed_keys ck
INNER JOIN OITW w WITH (NOLOCK)
    ON w.ItemCode = ck.ItemCode AND w.WhsCode = ck.WhsCode
LEFT JOIN OWHS wh WITH (NOLOCK) ON wh.WhsCode = w.WhsCode
LEFT JOIN OBIN db WITH (NOLOCK) ON wh.BinActivat = 'Y' AND db.AbsEntry = wh.DftBinAbs
OUTER APPLY (
    SELECT TOP 1 q.BinAbs, b.BinCode
    FROM OIBQ q WITH (NOLOCK)
    INNER JOIN OBIN b WITH (NOLOCK) ON b.AbsEntry = q.BinAbs
    WHERE wh.BinActivat = 'Y'
      AND q.ItemCode = w.ItemCode
      AND q.WhsCode = w.WhsCode
      AND ISNULL(q.OnHandQty, 0) > 0
    ORDER BY CASE WHEN q.BinAbs = wh.DftBinAbs THEN 0 ELSE 1 END, q.OnHandQty DESC, q.BinAbs ASC
) pb
ORDER BY w.ItemCode, w.WhsCode;
`

const QueryInventoryStockDeltaFallback = `
;WITH changed_keys AS (
    SELECT w.ItemCode, w.WhsCode
    FROM OITW w WITH (NOLOCK)
    INNER JOIN OITM m WITH (NOLOCK) ON m.ItemCode = w.ItemCode
    WHERE (w.OnHand <> 0 OR w.IsCommited <> 0 OR w.OnOrder <> 0 OR w.MinStock <> 0 OR w.MaxStock <> 0)
      AND (m.UpdateDate >= @SinceDate OR m.CreateDate >= @SinceDate)
    UNION
    SELECT DISTINCT l.ItemCode, l.Warehouse AS WhsCode
    FROM OINM l WITH (NOLOCK)
    WHERE l.CreateDate >= @SinceDate OR l.DocDate >= @SinceDate
)
SELECT
    w.ItemCode,
    w.WhsCode,
    ISNULL(w.OnHand, 0.0) AS OnHand,
    ISNULL(w.IsCommited, 0.0) AS IsCommited,
    ISNULL(w.OnOrder, 0.0) AS OnOrder,
    ISNULL(w.MinStock, 0.0) AS MinStock,
    ISNULL(w.MaxStock, 0.0) AS MaxStock,
    0 AS BinAbs,
    '' AS BinCode
FROM changed_keys ck
INNER JOIN OITW w WITH (NOLOCK)
    ON w.ItemCode = ck.ItemCode AND w.WhsCode = ck.WhsCode
ORDER BY w.ItemCode, w.WhsCode;
`

// A19: CreditLine is the real SAP B1 OCRD column for the credit limit and
// feeds business_partners.credit_limit (vw_supplier_aging_report /
// vw_customer_aging_report). GroupNum wires OCRD payment terms to OCTG (A23).
// A33: SAR is the deployment default currency (98_seed_currencies.sql).
const QueryBusinessPartners = `
SELECT
    CardCode,
    ISNULL(CardName, '') AS CardName,
    ISNULL(CardType, 'C') AS CardType,
    ISNULL(LicTradNum, '') AS LicTradNum,
    ISNULL(Phone1, '') AS Phone1,
    ISNULL(E_Mail, '') AS E_Mail,
    ISNULL(Currency, 'SAR') AS Currency,
    ISNULL(validFor, 'Y') AS validFor,
    ISNULL(Balance, 0.0) AS Balance,
    ISNULL(CreditLine, 0.0) AS CreditLimit,
    ISNULL(GroupNum, -1) AS GroupNum
FROM OCRD
ORDER BY CardCode;
`

// QueryBusinessPartnersFallback tolerates SAP B1 schemas where OCRD.CreditLine
// is not present (very old versions / localized installs): credit limits are
// skipped (target default 0) instead of failing the whole partners domain.
const QueryBusinessPartnersFallback = `
SELECT
    CardCode,
    ISNULL(CardName, '') AS CardName,
    ISNULL(CardType, 'C') AS CardType,
    ISNULL(LicTradNum, '') AS LicTradNum,
    ISNULL(Phone1, '') AS Phone1,
    ISNULL(E_Mail, '') AS E_Mail,
    ISNULL(Currency, 'SAR') AS Currency,
    ISNULL(validFor, 'Y') AS validFor,
    ISNULL(Balance, 0.0) AS Balance,
    ISNULL(GroupNum, -1) AS GroupNum
FROM OCRD
ORDER BY CardCode;
`

const QuerySalesOrdersHeader = `
SELECT 
    DocEntry,
    DocNum,
    DocDate,
    DocDueDate,
    ISNULL(CardCode, '') AS CardCode,
    ISNULL(CardName, '') AS CardName,
    ISNULL(DocTotal, 0.0) AS DocTotal,
    ISNULL(VatSum, 0.0) AS VatSum,
    ISNULL(DiscSum, 0.0) AS DiscSum,
    ISNULL(DocStatus, 'O') AS DocStatus,
    ISNULL(SlpCode, -1) AS SlpCode,
    ISNULL(Comments, '') AS Comments
FROM ORDR
WHERE DocDate >= @FromDate AND DocDate <= @ToDate
ORDER BY DocEntry;
`

const QuerySalesOrderLines = `
SELECT 
    DocEntry,
    LineNum,
    ISNULL(ItemCode, '') AS ItemCode,
    ISNULL(Dscription, '') AS Dscription,
    ISNULL(Quantity, 0.0) AS Quantity,
    ISNULL(Price, 0.0) AS Price,
    ISNULL(LineTotal, 0.0) AS LineTotal,
    ISNULL(VatSum, 0.0) AS VatSum,
    ISNULL(WhsCode, '') AS WhsCode,
    ISNULL(unitMsr, 'UNIT') AS unitMsr
FROM RDR1
WHERE DocEntry IN (%s)
ORDER BY DocEntry, LineNum;
`

const QuerySalesOrderLinesByDate = `
SELECT 
    l.DocEntry,
    l.LineNum,
    ISNULL(l.ItemCode, '') AS ItemCode,
    ISNULL(l.Dscription, '') AS Dscription,
    ISNULL(l.Quantity, 0.0) AS Quantity,
    ISNULL(l.Price, 0.0) AS Price,
    ISNULL(l.LineTotal, 0.0) AS LineTotal,
    ISNULL(l.VatSum, 0.0) AS VatSum,
    ISNULL(l.WhsCode, '') AS WhsCode,
    ISNULL(l.unitMsr, 'UNIT') AS unitMsr
FROM RDR1 l
INNER JOIN ORDR h ON l.DocEntry = h.DocEntry
WHERE h.DocDate >= @FromDate AND h.DocDate <= @ToDate
ORDER BY l.DocEntry, l.LineNum;
`

const QueryInvoicesHeader = `
SELECT 
    DocEntry,
    DocNum,
    DocDate,
    DocDueDate,
    ISNULL(CardCode, '') AS CardCode,
    ISNULL(CardName, '') AS CardName,
    ISNULL(DocTotal, 0.0) AS DocTotal,
    ISNULL(PaidToDate, 0.0) AS PaidToDate,
    ISNULL(VatSum, 0.0) AS VatSum,
    ISNULL(DiscSum, 0.0) AS DiscSum,
    ISNULL(DocStatus, 'C') AS DocStatus,
    ISNULL(SlpCode, -1) AS SlpCode,
    ISNULL(Comments, '') AS Comments,
    ISNULL(DocCur, 'SAR') AS DocCur,
    ISNULL(DocRate, 1.0) AS DocRate,
    ISNULL(CANCELED, 'N') AS CANCELED,
    ISNULL(DocType, 'I') AS DocType
FROM OINV
WHERE DocDate >= @FromDate AND DocDate <= @ToDate
ORDER BY DocEntry;
`

const QueryInvoiceLines = `
SELECT 
    DocEntry,
    LineNum,
    ISNULL(ItemCode, '') AS ItemCode,
    ISNULL(Dscription, '') AS Dscription,
    ISNULL(Quantity, 0.0) AS Quantity,
    ISNULL(Price, 0.0) AS Price,
    ISNULL(LineTotal, 0.0) AS LineTotal,
    ISNULL(VatSum, 0.0) AS VatSum,
    ISNULL(WhsCode, '') AS WhsCode,
    ISNULL(unitMsr, 'UNIT') AS unitMsr,
    ISNULL(DiscPrcnt, 0.0) AS DiscPrcnt,
    ISNULL(PriceBefDi, Price) AS PriceBefDi
FROM INV1
WHERE DocEntry IN (%s)
ORDER BY DocEntry, LineNum;
`

const QueryInvoiceLinesByDate = `
SELECT 
    l.DocEntry,
    l.LineNum,
    ISNULL(l.ItemCode, '') AS ItemCode,
    ISNULL(l.Dscription, '') AS Dscription,
    ISNULL(l.Quantity, 0.0) AS Quantity,
    ISNULL(l.Price, 0.0) AS Price,
    ISNULL(l.LineTotal, 0.0) AS LineTotal,
    ISNULL(l.VatSum, 0.0) AS VatSum,
    ISNULL(l.WhsCode, '') AS WhsCode,
    ISNULL(l.unitMsr, 'UNIT') AS unitMsr,
    ISNULL(l.DiscPrcnt, 0.0) AS DiscPrcnt,
    ISNULL(l.PriceBefDi, l.Price) AS PriceBefDi
FROM INV1 l
INNER JOIN OINV h ON l.DocEntry = h.DocEntry
WHERE h.DocDate >= @FromDate AND h.DocDate <= @ToDate
ORDER BY l.DocEntry, l.LineNum;
`

const QueryPriceLists = `
SELECT
    ListNum,
    ISNULL(ListName, '') AS ListName,
    ISNULL(PrimCurr, 'SAR') AS Currency,
    ISNULL(Factor, 1.0) AS Factor,
    ISNULL(BASE_NUM, 0) AS BasedOn,
    ISNULL(validFor, 'Y') AS validFor
FROM OPLN
ORDER BY ListNum;
`

const QueryPriceListsFallback = `
SELECT
    ListNum,
    ISNULL(ListName, '') AS ListName,
    'SAR' AS Currency,
    ISNULL(Factor, 1.0) AS Factor,
    0 AS BasedOn,
    'Y' AS validFor
FROM OPLN
ORDER BY ListNum;
`

const QueryPriceListItems = `
SELECT
    i.ItemCode,
    i.PriceList,
    ISNULL(i.Price, 0.0) AS Price,
    ISNULL(i.Currency, '') AS Currency,
    ISNULL(i.UomEntry, -1) AS UomEntry,
    COALESCE(
        NULLIF(LTRIM(RTRIM(u.UomCode)), ''),
        NULLIF(LTRIM(RTRIM(iu.UomCode)), ''),
        NULLIF(LTRIM(RTRIM(m.InvntryUom)), ''),
        ''
    ) AS UomCode
FROM ITM1 i
LEFT JOIN OUOM u ON i.UomEntry = u.UomEntry
LEFT JOIN OITM m ON i.ItemCode = m.ItemCode
LEFT JOIN OUOM iu ON m.IUoMEntry = iu.UomEntry
WHERE i.Price > 0
ORDER BY i.ItemCode, i.PriceList;
`

const QueryPriceListItemsDelta = `
SELECT
    i.ItemCode,
    i.PriceList,
    ISNULL(i.Price, 0.0) AS Price,
    ISNULL(i.Currency, '') AS Currency,
    ISNULL(i.UomEntry, -1) AS UomEntry,
    COALESCE(
        NULLIF(LTRIM(RTRIM(u.UomCode)), ''),
        NULLIF(LTRIM(RTRIM(bu.UomCode)), ''),
        NULLIF(LTRIM(RTRIM(iu.UomCode)), ''),
        NULLIF(LTRIM(RTRIM(m.InvntryUom)), ''),
        ''
    ) AS UomCode
FROM ITM1 i
LEFT JOIN OUOM u ON i.UomEntry = u.UomEntry
INNER JOIN OITM m ON i.ItemCode = m.ItemCode
LEFT JOIN OUGP ug ON m.UgpEntry = ug.UgpEntry AND m.UgpEntry > 0
LEFT JOIN OUOM bu ON ug.BaseUom = bu.UomEntry
LEFT JOIN OUOM iu ON m.IUoMEntry = iu.UomEntry AND m.IUoMEntry > 0
WHERE i.Price > 0 AND (
    m.UpdateDate > CAST(@SinceDate AS DATE)
    OR (m.UpdateDate = CAST(@SinceDate AS DATE) AND ISNULL(m.UpdateTS, 0) >= @SinceTime)
    OR m.CreateDate > CAST(@SinceDate AS DATE)
    OR (m.CreateDate = CAST(@SinceDate AS DATE) AND ISNULL(m.CreateTS, 0) >= @SinceTime)
)
ORDER BY i.ItemCode, i.PriceList;
`

const QueryPriceListItemsFallback = `
SELECT
    i.ItemCode,
    i.PriceList,
    ISNULL(i.Price, 0.0) AS Price,
    ISNULL(i.Currency, '') AS Currency,
    -1 AS UomEntry,
    COALESCE(
        NULLIF(LTRIM(RTRIM(bu.UomCode)), ''),
        NULLIF(LTRIM(RTRIM(iu.UomCode)), ''),
        NULLIF(LTRIM(RTRIM(m.InvntryUom)), ''),
        ''
    ) AS UomCode
FROM ITM1 i
LEFT JOIN OITM m ON i.ItemCode = m.ItemCode
LEFT JOIN OUGP ug ON m.UgpEntry = ug.UgpEntry AND m.UgpEntry > 0
LEFT JOIN OUOM bu ON ug.BaseUom = bu.UomEntry
LEFT JOIN OUOM iu ON m.IUoMEntry = iu.UomEntry AND m.IUoMEntry > 0
WHERE i.Price > 0
ORDER BY i.ItemCode, i.PriceList;
`

// QueryPriceListUoMItems extracts all per-UoM prices from ITM9 verbatim (both Auto = 'N'
// manual overrides and Auto = 'Y' auto-calculated rows including ReduceBy adjustments and
// explicit Price = 0 overrides).
const QueryPriceListUoMItems = `
SELECT
    i.ItemCode,
    i.PriceList,
    ISNULL(i.Price, 0.0) AS Price,
    ISNULL(i.Currency, '') AS Currency,
    ISNULL(i.UomEntry, -1) AS UomEntry,
    COALESCE(
        NULLIF(LTRIM(RTRIM(u.UomCode)), ''),
        NULLIF(LTRIM(RTRIM(bu.UomCode)), ''),
        NULLIF(LTRIM(RTRIM(iu.UomCode)), ''),
        NULLIF(LTRIM(RTRIM(m.InvntryUom)), ''),
        ''
    ) AS UomCode,
    ISNULL(i.AutoUpdate, 'N') AS Auto,
    ISNULL(i.Factor, 0.0) AS ReduceBy
FROM ITM9 i
LEFT JOIN OUOM u ON i.UomEntry = u.UomEntry
LEFT JOIN OITM m ON i.ItemCode = m.ItemCode
LEFT JOIN OUGP ug ON m.UgpEntry = ug.UgpEntry AND m.UgpEntry > 0
LEFT JOIN OUOM bu ON ug.BaseUom = bu.UomEntry
LEFT JOIN OUOM iu ON m.IUoMEntry = iu.UomEntry AND m.IUoMEntry > 0
WHERE (ISNULL(i.Price, 0.0) > 0 OR (ISNULL(i.AutoUpdate, 'N') = 'N' AND ISNULL(i.Price, 0.0) = 0))
ORDER BY i.ItemCode, i.PriceList, i.UomEntry;
`

// QueryPriceListUoMItemsDelta extracts all per-UoM prices from ITM9 verbatim (including
// Auto = 'Y' rows with ReduceBy adjustments) for items modified since @SinceDate/@SinceTime.
const QueryPriceListUoMItemsDelta = `
SELECT
    i.ItemCode,
    i.PriceList,
    ISNULL(i.Price, 0.0) AS Price,
    ISNULL(i.Currency, '') AS Currency,
    ISNULL(i.UomEntry, -1) AS UomEntry,
    COALESCE(
        NULLIF(LTRIM(RTRIM(u.UomCode)), ''),
        NULLIF(LTRIM(RTRIM(bu.UomCode)), ''),
        NULLIF(LTRIM(RTRIM(iu.UomCode)), ''),
        NULLIF(LTRIM(RTRIM(m.InvntryUom)), ''),
        ''
    ) AS UomCode,
    ISNULL(i.AutoUpdate, 'N') AS Auto,
    ISNULL(i.Factor, 0.0) AS ReduceBy
FROM ITM9 i
LEFT JOIN OUOM u ON i.UomEntry = u.UomEntry
INNER JOIN OITM m ON i.ItemCode = m.ItemCode
LEFT JOIN OUGP ug ON m.UgpEntry = ug.UgpEntry AND m.UgpEntry > 0
LEFT JOIN OUOM bu ON ug.BaseUom = bu.UomEntry
LEFT JOIN OUOM iu ON m.IUoMEntry = iu.UomEntry AND m.IUoMEntry > 0
WHERE (ISNULL(i.Price, 0.0) > 0 OR (ISNULL(i.AutoUpdate, 'N') = 'N' AND ISNULL(i.Price, 0.0) = 0))
  AND (
    m.UpdateDate > CAST(@SinceDate AS DATE)
    OR (m.UpdateDate = CAST(@SinceDate AS DATE) AND ISNULL(m.UpdateTS, 0) >= @SinceTime)
    OR m.CreateDate > CAST(@SinceDate AS DATE)
    OR (m.CreateDate = CAST(@SinceDate AS DATE) AND ISNULL(m.CreateTS, 0) >= @SinceTime)
  )
ORDER BY i.ItemCode, i.PriceList, i.UomEntry;
`

// QuerySellingPriceListItems extracts active ITM1 prices for a comma-separated list of
// selling OPLN.ListNum values (e.g. "2,3,5") regardless of OITM.UpdateDate so edits made
// on SAP's Inventory -> Price Lists screen are always detected.
const QuerySellingPriceListItems = `
SELECT
    i.ItemCode,
    i.PriceList,
    ISNULL(i.Price, 0.0) AS Price,
    ISNULL(i.Currency, '') AS Currency,
    ISNULL(i.UomEntry, -1) AS UomEntry,
    COALESCE(
        NULLIF(LTRIM(RTRIM(u.UomCode)), ''),
        NULLIF(LTRIM(RTRIM(bu.UomCode)), ''),
        NULLIF(LTRIM(RTRIM(iu.UomCode)), ''),
        NULLIF(LTRIM(RTRIM(m.InvntryUom)), ''),
        ''
    ) AS UomCode
FROM ITM1 i
LEFT JOIN OUOM u ON i.UomEntry = u.UomEntry
INNER JOIN OITM m ON i.ItemCode = m.ItemCode
LEFT JOIN OUGP ug ON m.UgpEntry = ug.UgpEntry AND m.UgpEntry > 0
LEFT JOIN OUOM bu ON ug.BaseUom = bu.UomEntry
LEFT JOIN OUOM iu ON m.IUoMEntry = iu.UomEntry AND m.IUoMEntry > 0
WHERE i.Price > 0
  AND CHARINDEX(',' + CAST(i.PriceList AS VARCHAR(20)) + ',', ',' + @PriceListNums + ',') > 0
ORDER BY i.ItemCode, i.PriceList;
`

// QuerySellingPriceListUoMItems extracts all per-UoM prices from ITM9 verbatim (both Auto = 'N'
// manual overrides and Auto = 'Y' auto-calculated rows including ReduceBy adjustments and
// explicit Price = 0 overrides) for selling OPLN.ListNum values regardless of OITM.UpdateDate.
const QuerySellingPriceListUoMItems = `
SELECT
    i.ItemCode,
    i.PriceList,
    ISNULL(i.Price, 0.0) AS Price,
    ISNULL(i.Currency, '') AS Currency,
    ISNULL(i.UomEntry, -1) AS UomEntry,
    COALESCE(
        NULLIF(LTRIM(RTRIM(u.UomCode)), ''),
        NULLIF(LTRIM(RTRIM(bu.UomCode)), ''),
        NULLIF(LTRIM(RTRIM(iu.UomCode)), ''),
        NULLIF(LTRIM(RTRIM(m.InvntryUom)), ''),
        ''
    ) AS UomCode,
    ISNULL(i.AutoUpdate, 'N') AS Auto,
    ISNULL(i.Factor, 0.0) AS ReduceBy
FROM ITM9 i
LEFT JOIN OUOM u ON i.UomEntry = u.UomEntry
INNER JOIN OITM m ON i.ItemCode = m.ItemCode
LEFT JOIN OUGP ug ON m.UgpEntry = ug.UgpEntry AND m.UgpEntry > 0
LEFT JOIN OUOM bu ON ug.BaseUom = bu.UomEntry
LEFT JOIN OUOM iu ON m.IUoMEntry = iu.UomEntry AND m.IUoMEntry > 0
WHERE (ISNULL(i.Price, 0.0) > 0 OR (ISNULL(i.AutoUpdate, 'N') = 'N' AND ISNULL(i.Price, 0.0) = 0))
  AND CHARINDEX(',' + CAST(i.PriceList AS VARCHAR(20)) + ',', ',' + @PriceListNums + ',') > 0
ORDER BY i.ItemCode, i.PriceList, i.UomEntry;
`

const QueryBPAddresses = `
SELECT
    CardCode,
    AdresType,
    ISNULL(Address, '') AS Address,
    ISNULL(Street, '') AS Street,
    ISNULL(City, '') AS City,
    ISNULL(Country, '') AS Country,
    ISNULL(ZipCode, '') AS ZipCode,
    ISNULL(State1, '') AS State1,
    ISNULL(Phone1, '') AS Phone1,
    ISNULL(Phone2, '') AS Phone2
FROM CRD1
ORDER BY CardCode, AdresType;
`

// Purchase Orders (OPOR / POR1)

const QueryPurchaseOrdersHeader = `
SELECT 
    DocEntry,
    DocNum,
    DocDate,
    DocDueDate,
    ISNULL(CardCode, '') AS CardCode,
    ISNULL(CardName, '') AS CardName,
    ISNULL(DocTotal, 0.0) AS DocTotal,
    ISNULL(VatSum, 0.0) AS VatSum,
    ISNULL(DiscSum, 0.0) AS DiscSum,
    ISNULL(DocStatus, 'O') AS DocStatus,
    ISNULL(SlpCode, -1) AS SlpCode,
    ISNULL(Comments, '') AS Comments
FROM OPOR
WHERE DocDate >= @FromDate AND DocDate <= @ToDate
ORDER BY DocEntry;
`

const QueryPurchaseOrderLines = `
SELECT 
    DocEntry,
    LineNum,
    ISNULL(ItemCode, '') AS ItemCode,
    ISNULL(Dscription, '') AS Dscription,
    ISNULL(Quantity, 0.0) AS Quantity,
    ISNULL(Price, 0.0) AS Price,
    ISNULL(LineTotal, 0.0) AS LineTotal,
    ISNULL(VatSum, 0.0) AS VatSum,
    ISNULL(WhsCode, '') AS WhsCode,
    ISNULL(unitMsr, 'UNIT') AS unitMsr,
    ISNULL(OpenQty, 0.0) AS OpenQty
FROM POR1
WHERE DocEntry IN (%s)
ORDER BY DocEntry, LineNum;
`

// Goods Receipt PO (OPDN / PDN1)

const QueryGoodsReceiptsHeader = `
SELECT 
    DocEntry,
    DocNum,
    DocDate,
    DocDueDate,
    ISNULL(CardCode, '') AS CardCode,
    ISNULL(CardName, '') AS CardName,
    ISNULL(DocTotal, 0.0) AS DocTotal,
    ISNULL(VatSum, 0.0) AS VatSum,
    ISNULL(DocStatus, 'C') AS DocStatus,
    ISNULL(Comments, '') AS Comments,
    ISNULL(CANCELED, 'N') AS CANCELED
FROM OPDN
WHERE DocDate >= @FromDate AND DocDate <= @ToDate
ORDER BY DocEntry;
`

const QueryGoodsReceiptLines = `
SELECT 
    DocEntry,
    LineNum,
    ISNULL(ItemCode, '') AS ItemCode,
    ISNULL(Dscription, '') AS Dscription,
    ISNULL(Quantity, 0.0) AS Quantity,
    ISNULL(Price, 0.0) AS Price,
    ISNULL(LineTotal, 0.0) AS LineTotal,
    ISNULL(VatSum, 0.0) AS VatSum,
    ISNULL(WhsCode, '') AS WhsCode,
    ISNULL(unitMsr, 'UNIT') AS unitMsr,
    ISNULL(BaseEntry, -1) AS BaseEntry,
    ISNULL(BaseLine, -1) AS BaseLine,
    ISNULL(BaseType, -1) AS BaseType
FROM PDN1
WHERE DocEntry IN (%s)
ORDER BY DocEntry, LineNum;
`

// Stock Movements (OINM Item Ledger)

const QueryStockMovementsOINM = `
SELECT 
    TransNum,
    TransType,
    ISNULL(CreatedBy, -1) AS CreatedBy,
    ISNULL(BASE_REF, '') AS BaseRef,
    DocDate,
    ISNULL(ItemCode, '') AS ItemCode,
    ISNULL(Warehouse, '') AS Warehouse,
    ISNULL(InQty, 0.0) AS InQty,
    ISNULL(OutQty, 0.0) AS OutQty,
    ISNULL(Price, 0.0) AS Price,
    ISNULL(CalcPrice, Price) AS CalcPrice,
    ISNULL(TransValue, 0.0) AS TransValue
FROM OINM WITH (NOLOCK)
WHERE DocDate >= @FromDate AND DocDate < @ToDate
ORDER BY DocDate, TransNum;
`

// Incoming Payments (ORCT / RCT2)

const QueryIncomingPaymentsHeader = `
SELECT 
    DocEntry,
    DocNum,
    DocDate,
    ISNULL(CardCode, '') AS CardCode,
    ISNULL(CardName, '') AS CardName,
    ISNULL(DocCurr, 'SAR') AS DocCurr,
    ISNULL(DocTotal, 0.0) AS DocTotal,
    ISNULL(CashSum, 0.0) AS CashSum,
    ISNULL(TrsfrSum, 0.0) AS TrsfrSum,
    ISNULL(TrsfrRef, '') AS TrsfrRef,
    ISNULL(CheckSum, 0.0) AS CheckSum,
    ISNULL(CreditSum, 0.0) AS CreditSum,
    ISNULL(Comments, '') AS Comments,
    ISNULL(JrnlMemo, '') AS JrnlMemo
FROM ORCT
WHERE DocDate >= @FromDate AND DocDate <= @ToDate
ORDER BY DocEntry;
`

const QueryIncomingPaymentInvoices = `
SELECT 
    r.DocNum,
    r.LineId,
    r.InvoiceId,
    r.InvType,
    ISNULL(r.SumApplied, 0.0) AS SumApplied,
    ISNULL(inv.DocNum, -1) AS InvoiceDocNum
FROM RCT2 r
LEFT JOIN OINV inv ON r.InvoiceId = inv.DocEntry AND r.InvType = 13
WHERE r.DocNum IN (%s)
ORDER BY r.DocNum, r.LineId;
`

// A21: Sales Returns / A/R Credit Memos (ORIN / RIN1).
const QueryCreditMemosHeader = `
SELECT 
    DocEntry,
    DocNum,
    DocDate,
    ISNULL(CardCode, '') AS CardCode,
    ISNULL(CardName, '') AS CardName,
    ISNULL(DocTotal, 0.0) AS DocTotal,
    ISNULL(VatSum, 0.0) AS VatSum,
    ISNULL(DiscSum, 0.0) AS DiscSum,
    ISNULL(CANCELED, 'N') AS CANCELED,
    ISNULL(Comments, '') AS Comments
FROM ORIN
WHERE DocDate >= @FromDate AND DocDate <= @ToDate
ORDER BY DocEntry;
`

const QueryCreditMemoLines = `
SELECT 
    DocEntry,
    LineNum,
    ISNULL(ItemCode, '') AS ItemCode,
    ISNULL(Dscription, '') AS Dscription,
    ISNULL(Quantity, 0.0) AS Quantity,
    ISNULL(Price, 0.0) AS Price,
    ISNULL(LineTotal, 0.0) AS LineTotal,
    ISNULL(VatSum, 0.0) AS VatSum,
    ISNULL(WhsCode, '') AS WhsCode,
    ISNULL(unitMsr, 'UNIT') AS unitMsr,
    ISNULL(BaseEntry, -1) AS BaseEntry,
    ISNULL(BaseType, -1) AS BaseType
FROM RIN1
WHERE DocEntry IN (%s)
ORDER BY DocEntry, LineNum;
`

// A21: A/R Returns (ORDN / RDN1) — customer returns without a credit memo.
const QueryReturnOrdersHeader = `
SELECT 
    DocEntry,
    DocNum,
    DocDate,
    ISNULL(CardCode, '') AS CardCode,
    ISNULL(CardName, '') AS CardName,
    ISNULL(DocTotal, 0.0) AS DocTotal,
    ISNULL(VatSum, 0.0) AS VatSum,
    ISNULL(DiscSum, 0.0) AS DiscSum,
    ISNULL(CANCELED, 'N') AS CANCELED,
    ISNULL(Comments, '') AS Comments
FROM ORDN
WHERE DocDate >= @FromDate AND DocDate <= @ToDate
ORDER BY DocEntry;
`

const QueryReturnOrderLines = `
SELECT 
    DocEntry,
    LineNum,
    ISNULL(ItemCode, '') AS ItemCode,
    ISNULL(Dscription, '') AS Dscription,
    ISNULL(Quantity, 0.0) AS Quantity,
    ISNULL(Price, 0.0) AS Price,
    ISNULL(LineTotal, 0.0) AS LineTotal,
    ISNULL(VatSum, 0.0) AS VatSum,
    ISNULL(WhsCode, '') AS WhsCode,
    ISNULL(unitMsr, 'UNIT') AS unitMsr,
    ISNULL(BaseEntry, -1) AS BaseEntry,
    ISNULL(BaseType, -1) AS BaseType
FROM RDN1
WHERE DocEntry IN (%s)
ORDER BY DocEntry, LineNum;
`

// A22: Inter-store Inventory Transfers (OWTR / WTR1).
const QueryTransfersHeader = `
SELECT 
    DocEntry,
    DocNum,
    DocDate,
    ISNULL(Filler, '') AS Filler,
    ISNULL(ToWhsCode, '') AS ToWarehouse,
    ISNULL(Comments, '') AS Comments
FROM OWTR
WHERE DocDate >= @FromDate AND DocDate <= @ToDate
ORDER BY DocEntry;
`

const QueryTransferLines = `
SELECT 
    DocEntry,
    LineNum,
    ISNULL(ItemCode, '') AS ItemCode,
    ISNULL(Dscription, '') AS Dscription,
    ISNULL(Quantity, 0.0) AS Quantity,
    ISNULL(WhsCode, '') AS WhsCode,
    ISNULL(unitMsr, 'UNIT') AS unitMsr
FROM WTR1
WHERE DocEntry IN (%s)
ORDER BY DocEntry, LineNum;
`

// A23: Payment Terms Master (OCTG).
const QueryPaymentTerms = `
SELECT 
    GroupNum,
    ISNULL(PymntGroup, '') AS PymGroup,
    ISNULL(PayDuMonth, 0) AS InstMonths,
    0 AS InstDays,
    ISNULL(ExtraMonth, 0) AS ExtraMonths,
    ISNULL(ExtraDays, 0) AS ExtraDays,
    ISNULL(DiscPrcnt, 0.0) AS DiscPrcnt,
    ISNULL(DiscDays, 0) AS DiscDays
FROM OCTG
ORDER BY GroupNum;
`

// A31: Outgoing Payments (OVPM / VPM2). VPM2.ObjType 22 = Purchase Order allocation.
const QueryOutgoingPaymentsHeader = `
SELECT 
    DocEntry,
    DocNum,
    DocDate,
    ISNULL(CardCode, '') AS CardCode,
    ISNULL(CardName, '') AS CardName,
    ISNULL(DocCurr, 'SAR') AS DocCurr,
    ISNULL(DocTotal, 0.0) AS DocTotal,
    ISNULL(CashSum, 0.0) AS CashSum,
    ISNULL(TrsfrSum, 0.0) AS TrsfrSum,
    ISNULL(TrsfrRef, '') AS TrsfrRef,
    ISNULL(CheckSum, 0.0) AS CheckSum,
    ISNULL(CreditSum, 0.0) AS CreditSum,
    ISNULL(Comments, '') AS Comments,
    ISNULL(JrnlMemo, '') AS JrnlMemo
FROM OVPM
WHERE DocDate >= @FromDate AND DocDate <= @ToDate
ORDER BY DocEntry;
`

const QueryOutgoingPaymentDocuments = `
SELECT 
    r.DocNum,
    r.LineId,
    r.ObjType,
    r.DocEntry,
    ISNULL(r.SumApplied, 0.0) AS SumApplied
FROM VPM2 r
WHERE r.DocNum IN (%s)
ORDER BY r.DocNum, r.LineId;
`
